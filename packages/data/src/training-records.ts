import { z } from "zod";
import {
  createGoal,
  createMealLogEntry,
  createPlannedWorkout,
  createWorkoutSession,
  createWeighIn,
  GOAL_KINDS,
  isIsoDate,
  ok,
  WEIGH_IN_SOURCES,
  type Goal,
  type MealLogEntry,
  type PlannedWorkout,
  type Phase,
  type Result,
  type SessionSet,
  type WeighIn,
  type WorkoutSession,
} from "@sinew/domain";
import { ACTIVITY_COLLECTION_SCHEMAS } from "./activity-records";
import { MEASURE_COLLECTION_SCHEMAS } from "./measure-records";
import { PRICE_COLLECTION_SCHEMAS } from "./price-records";
import { RECORD_COLLECTION_SCHEMAS } from "./record-records";
import { RECURRING_COLLECTION_SCHEMAS } from "./recurring-records";
import { TEMPLATE_COLLECTION_SCHEMAS } from "./template-records";
import { WELLNESS_COLLECTION_SCHEMAS } from "./wellness-records";
import { FILL_PREFERENCES_COLLECTION_SCHEMAS } from "./fill-preferences-records";
import { NUTRITION_TARGETS_COLLECTION_SCHEMAS } from "./nutrition-targets-records";
import { PROGRESS_PHOTO_COLLECTION_SCHEMAS } from "./progress-photo-records";
import { SUPPLEMENT_COLLECTION_SCHEMAS } from "./supplement-records";
import { EFFORT_COLLECTION_SCHEMAS } from "./effort-records";
import { GEAR_COLLECTION_SCHEMAS } from "./gear-records";
import { HEALTH_COLLECTION_SCHEMAS } from "./health-records";
import { LIFESTYLE_COLLECTION_SCHEMAS } from "./lifestyle-records";
import { RUN_TEST_COLLECTION_SCHEMAS } from "./run-test-records";
import { CUSTOM_EXERCISE_COLLECTION_SCHEMAS } from "./custom-exercise-records";
import { PROFILE_COLLECTION_SCHEMAS } from "./profile-records";
import { SCALE_COLLECTION_SCHEMAS } from "./scale-records";
import { DOMAIN_COLLECTION_SCHEMAS, fail, freeIntakeInputFrom, FreeIntakeDataSchema, freeIntakeToData, IdSchema, parseWith, PlanItemDataSchema, planItemFromData, planItemToData, viaFactory } from "./domain-records";
import { toJson, type Json } from "./json";
import { FOOD_MICROS_COLLECTION_SCHEMAS } from "./food-micros-records";
import { SPENDING_SETTINGS_COLLECTION_SCHEMAS } from "./spending-settings-records";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for the training side: weigh-ins, what was eaten, goals and the training plan.
 * Same rules as `domain-records`: reading goes through the domain factories and ends in a one-line
 * error, writing emits only the fields this version knows, unknown fields are ignored on read.
 * `workout_sessions` stores the finished session of the live workout; its invariants live in `createWorkoutSession`.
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
});

export function weighInToData(w: WeighIn): Json {
  return {
    id: w.id,
    day: w.day,
    weightKg: w.weightKg,
    ...(w.bodyFatPercent === undefined ? {} : { bodyFatPercent: w.bodyFatPercent }),
    source: w.source,
    ...(w.note === undefined ? {} : { note: w.note }),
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

// ---------------------------------------------------------------- workout sessions

/** Spreads to nothing when the value is absent, so optional fields never carry `undefined` (the types forbid it). */
const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

const NonNegative = z.number().finite().nonnegative();
const ZoneSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)]);
const TargetSchema = z.union([
  z.object({ zone: ZoneSchema }),
  z.object({ percent: z.number().finite(), of: z.enum(["ftp", "pace", "hr"]) }),
  z.object({ rpe: z.number().finite() }),
]);
const LoadSchema = z.union([z.object({ kg: NonNegative }), z.object({ percentOf1RM: NonNegative }), z.object({ bodyweight: z.literal(true) })]);

const PhaseDataSchema = z.object({
  index: z.number().int().nonnegative(),
  kind: z.enum(["interval", "set", "hold", "rest", "emom-round", "amrap"]),
  label: z.string().optional(),
  durationSeconds: NonNegative.optional(),
  distanceMeters: NonNegative.optional(),
  target: TargetSchema.optional(),
  ramp: z.object({ from: z.number().finite(), to: z.number().finite() }).optional(),
  reps: NonNegative.optional(),
  load: LoadSchema.optional(),
  rir: NonNegative.optional(),
  setNumber: z.number().int().positive().optional(),
  setCount: z.number().int().positive().optional(),
  round: z.object({ index: z.number().int().positive(), of: z.number().int().positive() }).optional(),
  items: z.array(z.object({ label: z.string(), reps: NonNegative.optional() })).optional(),
  restMinute: z.literal(true).optional(),
});

const SessionResultSchema = z.object({
  reps: NonNegative.optional(),
  loadKg: NonNegative.optional(),
  rir: NonNegative.optional(),
  rpe: NonNegative.optional(),
  seconds: NonNegative.optional(),
  rounds: NonNegative.optional(),
});

export const WorkoutSessionDataSchema = z.object({
  id: IdSchema,
  title: z.string().optional(),
  startedAtMs: z.number().finite(),
  finishedAtMs: z.number().finite(),
  activeSeconds: z.number().finite(),
  totalSeconds: z.number().finite(),
  pausedSeconds: z.number().finite(),
  restSeconds: z.number().finite(),
  pauses: z.array(z.object({ fromMs: z.number().finite(), toMs: z.number().finite() })),
  closeReason: z.enum(["completed", "stopped-early"]),
  sets: z.array(
    z.object({
      phase: PhaseDataSchema,
      outcome: z.enum(["done", "skipped", "partial", "not-done"]),
      result: SessionResultSchema.optional(),
      source: z.enum(["user", "timer"]).optional(),
    }),
  ),
  counts: z.object({ done: z.number().int().nonnegative(), skipped: z.number().int().nonnegative(), partial: z.number().int().nonnegative(), notDone: z.number().int().nonnegative() }),
});

type PhaseData = z.infer<typeof PhaseDataSchema>;
type SessionData = z.infer<typeof WorkoutSessionDataSchema>;

const phaseOf = (p: PhaseData): Phase => ({
  index: p.index,
  kind: p.kind,
  ...opt("label", p.label),
  ...opt("durationSeconds", p.durationSeconds),
  ...opt("distanceMeters", p.distanceMeters),
  ...opt("target", p.target),
  ...opt("ramp", p.ramp),
  ...opt("reps", p.reps),
  ...opt("load", p.load),
  ...opt("rir", p.rir),
  ...opt("setNumber", p.setNumber),
  ...opt("setCount", p.setCount),
  ...opt("round", p.round),
  ...opt("items", p.items?.map((item) => ({ label: item.label, ...opt("reps", item.reps) }))),
  ...opt("restMinute", p.restMinute),
});

const setOf = (set: SessionData["sets"][number]): SessionSet => ({
  phase: phaseOf(set.phase),
  outcome: set.outcome,
  ...opt("result", set.result === undefined ? undefined : { ...opt("reps", set.result.reps), ...opt("loadKg", set.result.loadKg), ...opt("rir", set.result.rir), ...opt("rpe", set.result.rpe), ...opt("seconds", set.result.seconds), ...opt("rounds", set.result.rounds) }),
  ...opt("source", set.source),
});

export function workoutSessionToData(w: WorkoutSession): Json {
  return toJson(w);
}

export function workoutSessionFromData(data: unknown): Result<WorkoutSession, string> {
  const parsed = parseWith(WorkoutSessionDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const made = createWorkoutSession({
    id: raw.id,
    ...opt("title", raw.title),
    startedAtMs: raw.startedAtMs,
    finishedAtMs: raw.finishedAtMs,
    activeSeconds: raw.activeSeconds,
    totalSeconds: raw.totalSeconds,
    pausedSeconds: raw.pausedSeconds,
    restSeconds: raw.restSeconds,
    pauses: raw.pauses.map((p) => ({ fromMs: p.fromMs, toMs: p.toMs })),
    closeReason: raw.closeReason,
    sets: raw.sets.map(setOf),
    counts: { done: raw.counts.done, skipped: raw.counts.skipped, partial: raw.counts.partial, notDone: raw.counts.notDone },
  });
  return made.ok ? made : fail("workout session", `${made.error.field}: ${made.error.reason}`);
}

// ---------------------------------------------------------------- collection schemas

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const TRAINING_COLLECTION_SCHEMAS: CollectionSchemas = {
  weigh_ins: viaFactory(weighInFromData),
  meal_log: viaFactory(mealLogFromData),
  goals: viaFactory(goalFromData),
  planned_workouts: viaFactory(plannedWorkoutFromData),
  workout_sessions: viaFactory(workoutSessionFromData),
};

/** Every collection that has a domain bridge. The two sets never share a name. */
export const ALL_DOMAIN_COLLECTION_SCHEMAS: CollectionSchemas = {
  ...DOMAIN_COLLECTION_SCHEMAS,
  ...TRAINING_COLLECTION_SCHEMAS,
  ...ACTIVITY_COLLECTION_SCHEMAS,
  ...PRICE_COLLECTION_SCHEMAS,
  ...TEMPLATE_COLLECTION_SCHEMAS,
  ...RECURRING_COLLECTION_SCHEMAS,
  ...MEASURE_COLLECTION_SCHEMAS,
  ...RECORD_COLLECTION_SCHEMAS,
  ...WELLNESS_COLLECTION_SCHEMAS,
  ...PROFILE_COLLECTION_SCHEMAS,
  ...NUTRITION_TARGETS_COLLECTION_SCHEMAS,
  ...FILL_PREFERENCES_COLLECTION_SCHEMAS,
  ...PROGRESS_PHOTO_COLLECTION_SCHEMAS,
  ...SUPPLEMENT_COLLECTION_SCHEMAS,
  ...LIFESTYLE_COLLECTION_SCHEMAS,
  ...CUSTOM_EXERCISE_COLLECTION_SCHEMAS,
  ...GEAR_COLLECTION_SCHEMAS,
  ...EFFORT_COLLECTION_SCHEMAS,
  ...HEALTH_COLLECTION_SCHEMAS,
  ...RUN_TEST_COLLECTION_SCHEMAS,
  ...SCALE_COLLECTION_SCHEMAS,
  ...SPENDING_SETTINGS_COLLECTION_SCHEMAS,
  ...FOOD_MICROS_COLLECTION_SCHEMAS,
};
