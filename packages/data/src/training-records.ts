import { z } from "zod";
import { createGoal, createMealLogEntry, createPlannedWorkout, createWeighIn, GOAL_KINDS, isIsoDate, ok, WEIGH_IN_SOURCES, type Goal, type MealLogEntry, type PlannedWorkout, type Result, type WeighIn } from "@sinew/domain";
import { fail, freeIntakeInputFrom, FreeIntakeDataSchema, freeIntakeToData, IdSchema, parseWith, PlanItemDataSchema, planItemFromData, planItemToData, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for the training side: weigh-ins, what was eaten, goals and the training plan.
 * Same rules as `domain-records`: reading goes through the domain factories and ends in a one-line
 * error, writing emits only the fields this version knows, unknown fields are ignored on read.
 */

/** Longest `script` accepted: it stays an opaque string for the data layer, but not an unbounded one. */
export const MAX_SCRIPT_LENGTH = 100_000;

const dayOf = (path: string, raw: string): Result<WeighIn["day"], string> =>
  isIsoDate(raw) ? ok(raw) : fail(path, "not a real calendar date (YYYY-MM-DD)");

// ---------------------------------------------------------------- weigh-ins

export const WeighInDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  weightKg: z.number(),
  bodyFatPercent: z.number().optional(),
  source: z.enum(WEIGH_IN_SOURCES),
  note: z.string().optional(),
  outOfProtocol: z.literal(true).optional(),
});

export function weighInToData(w: WeighIn): Json {
  return {
    id: w.id,
    day: w.day,
    weightKg: w.weightKg,
    ...(w.bodyFatPercent === undefined ? {} : { bodyFatPercent: w.bodyFatPercent }),
    source: w.source,
    ...(w.note === undefined ? {} : { note: w.note }),
    ...(w.outOfProtocol === undefined ? {} : { outOfProtocol: true }),
  };
}

export function weighInFromData(data: unknown): Result<WeighIn, string> {
  const parsed = parseWith(WeighInDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const day = dayOf("day", raw.day);
  if (!day.ok) return day;
  const made = createWeighIn({
    id: raw.id,
    day: day.value,
    weightKg: raw.weightKg,
    ...(raw.bodyFatPercent === undefined ? {} : { bodyFatPercent: raw.bodyFatPercent }),
    source: raw.source,
    ...(raw.note === undefined ? {} : { note: raw.note }),
    ...(raw.outOfProtocol === undefined ? {} : { outOfProtocol: true as const }),
  });
  return made.ok ? made : fail("weigh-in", made.error);
}

// ---------------------------------------------------------------- meal log

/**
 * An entry has the shape of a plan item (without `locked`) plus the link to the plan, or, instead of `ref`, `free`: free energy
 * eaten off the plan. A macro the person did not give is absent (unknown), never written as 0. Records written before free
 * energy existed have `ref` and read unchanged.
 */
export const MealLogDataSchema = PlanItemDataSchema.omit({ locked: true, ref: true }).extend({
  ref: PlanItemDataSchema.shape.ref.optional(),
  free: FreeIntakeDataSchema.optional(),
  plannedItemId: IdSchema.optional(),
});

export function mealLogToData(entry: MealLogEntry): Json {
  if (entry.free !== undefined) {
    const base = { id: entry.id, day: entry.day, slot: entry.slot, free: freeIntakeToData(entry.free) };
    return entry.plannedItemId === undefined ? base : { ...base, plannedItemId: entry.plannedItemId };
  }
  const base = planItemToData({ id: entry.id, day: entry.day, slot: entry.slot, ref: entry.ref }) as Record<string, Json>;
  return entry.plannedItemId === undefined ? base : { ...base, plannedItemId: entry.plannedItemId };
}

export function mealLogFromData(data: unknown): Result<MealLogEntry, string> {
  const parsed = parseWith(MealLogDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (raw.free !== undefined) {
    if (raw.ref !== undefined) return fail("meal log entry", "has both a food and free energy");
    if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
    const made = createMealLogEntry({ id: raw.id, day: raw.day, slot: raw.slot, free: freeIntakeInputFrom(raw.free), ...(raw.plannedItemId === undefined ? {} : { plannedItemId: raw.plannedItemId }) });
    return made.ok ? made : fail("meal log entry", made.error);
  }
  if (raw.ref === undefined) return fail("meal log entry", "has neither a food nor free energy");
  // The reference, the day and the slot follow exactly the plan item rules: one reader, no parallel logic.
  const item = planItemFromData({ id: raw.id, day: raw.day, slot: raw.slot, ref: raw.ref });
  if (!item.ok) return item;
  const made = createMealLogEntry({
    id: item.value.id,
    day: item.value.day,
    slot: item.value.slot,
    ref: item.value.ref,
    ...(raw.plannedItemId === undefined ? {} : { plannedItemId: raw.plannedItemId }),
  });
  return made.ok ? made : fail("meal log entry", made.error);
}

// ---------------------------------------------------------------- goals

export const GoalDataSchema = z.object({
  id: IdSchema,
  kind: z.enum(GOAL_KINDS),
  direction: z.enum(["decrease", "increase"]),
  target: z.number(),
  unit: z.string(),
  subject: z.string().optional(),
  deadline: z.string().optional(),
  startValue: z.number(),
  startDay: z.string(),
  achievedOn: z.string().optional(),
});

export function goalToData(g: Goal): Json {
  return {
    id: g.id,
    kind: g.kind,
    direction: g.direction,
    target: g.target,
    unit: g.unit,
    ...(g.subject === undefined ? {} : { subject: g.subject }),
    ...(g.deadline === undefined ? {} : { deadline: g.deadline }),
    startValue: g.startValue,
    startDay: g.startDay,
    ...(g.achievedOn === undefined ? {} : { achievedOn: g.achievedOn }),
  };
}

export function goalFromData(data: unknown): Result<Goal, string> {
  const parsed = parseWith(GoalDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const startDay = dayOf("startDay", raw.startDay);
  if (!startDay.ok) return startDay;
  let deadline: Goal["startDay"] | undefined;
  if (raw.deadline !== undefined) {
    const d = dayOf("deadline", raw.deadline);
    if (!d.ok) return d;
    deadline = d.value;
  }
  let achievedOn: Goal["startDay"] | undefined;
  if (raw.achievedOn !== undefined) {
    const d = dayOf("achievedOn", raw.achievedOn);
    if (!d.ok) return d;
    achievedOn = d.value;
  }
  const made = createGoal({
    id: raw.id,
    kind: raw.kind,
    direction: raw.direction,
    target: raw.target,
    unit: raw.unit,
    ...(raw.subject === undefined ? {} : { subject: raw.subject }),
    ...(deadline === undefined ? {} : { deadline }),
    startValue: raw.startValue,
    startDay: startDay.value,
    ...(achievedOn === undefined ? {} : { achievedOn }),
  });
  return made.ok ? made : fail("goal", made.error);
}

// ---------------------------------------------------------------- planned workouts

export const PlannedWorkoutDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  startTime: z.string().optional(),
  title: z.string(),
  sport: z.string(),
  script: z.string().max(MAX_SCRIPT_LENGTH),
  durationSeconds: z.number().optional(),
  locked: z.boolean().optional(),
  source: z.enum(["local", "intervals"]),
  externalId: z.string().optional(),
  sync: z.enum(["in-sync", "needs-send", "needs-delete-remote", "local-only"]),
});

export function plannedWorkoutToData(w: PlannedWorkout): Json {
  return {
    id: w.id,
    day: w.day,
    ...(w.startTime === undefined ? {} : { startTime: w.startTime }),
    title: w.title,
    sport: w.sport,
    script: w.script,
    ...(w.durationSeconds === undefined ? {} : { durationSeconds: w.durationSeconds }),
    ...(w.locked === undefined ? {} : { locked: w.locked }),
    source: w.source,
    ...(w.externalId === undefined ? {} : { externalId: w.externalId }),
    sync: w.sync,
  };
}

export function plannedWorkoutFromData(data: unknown): Result<PlannedWorkout, string> {
  const parsed = parseWith(PlannedWorkoutDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const day = dayOf("day", raw.day);
  if (!day.ok) return day;
  const made = createPlannedWorkout({
    id: raw.id,
    day: day.value,
    ...(raw.startTime === undefined ? {} : { startTime: raw.startTime }),
    title: raw.title,
    sport: raw.sport,
    script: raw.script,
    ...(raw.durationSeconds === undefined ? {} : { durationSeconds: raw.durationSeconds }),
    ...(raw.locked === undefined ? {} : { locked: raw.locked }),
    source: raw.source,
    ...(raw.externalId === undefined ? {} : { externalId: raw.externalId }),
    sync: raw.sync,
  });
  return made.ok ? made : fail("planned workout", made.error);
}

// ---------------------------------------------------------------- collection schemas

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const TRAINING_COLLECTION_SCHEMAS: CollectionSchemas = {
  weigh_ins: viaFactory(weighInFromData),
  meal_log: viaFactory(mealLogFromData),
  goals: viaFactory(goalFromData),
  planned_workouts: viaFactory(plannedWorkoutFromData),
};

