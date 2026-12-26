import { z } from "zod";
import { type Phase, type Result, type SessionSet, type WorkoutSession } from "@sinew/domain";
import { createWorkoutSession } from "@sinew/domain/live-workout";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import { toJson, type Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * `workout_sessions` stores the finished session of the live workout; its invariants live in `createWorkoutSession`.
 * A file of its own (not in `training-records`) so the first visit, which reads weigh-ins, goals and the plan, does not load the live workout.
 */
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
  sport: z.string().optional(),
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
    ...opt("sport", raw.sport),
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

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const WORKOUT_SESSION_COLLECTION_SCHEMAS: CollectionSchemas = {
  workout_sessions: viaFactory(workoutSessionFromData),
};
