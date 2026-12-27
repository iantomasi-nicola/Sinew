import { z } from "zod";
import { createPlannedWorkout, err, mergeRemote, ok, type DailySteps, type DailyWellness, type IcuActivity, type IcuActivityImport, type IcuEvent, type IcuUntranslated, type IcuWellness, type IsoDate, type MergeConflict, type PlannedWorkout, type Result, type WeighIn } from "@sinew/domain";
import { fromIntervals, icuKey } from "@sinew/domain/intervals-icu";
import { canonicalJson, toJson, type Json } from "./json";
import { INTERVALS_NAMESPACE, nameUuid } from "./name-uuid";
import { describeIssues, type RecordKey } from "./record";
import { MAX_SCRIPT_LENGTH, plannedWorkoutToData, TRAINING_COLLECTION_SCHEMAS, weighInToData } from "./training-records";
import { dailyWellnessToData, WELLNESS_COLLECTION_SCHEMAS } from "./wellness-records";

/**
 * intervals.icu, read side, in the data layer. What arrives from the network passes the Zod schemas below, item by
 * item: a bad item goes to `quarantined` with a one-line reason and its payload, and never stops the others. The valid
 * ones go through the domain conversion (`fromIntervals`, `mergeRemote`) and come out as record DRAFTS for the existing
 * bridges (`planned_workouts`, `weigh_ins`, `daily_wellness`), keyed by name-based UUIDs of the intervals.icu ids: importing the same read
 * twice gives the same keys and, the second time, no drafts at all. Nothing here reads the network, the clock or the store.
 */

// ---------------------------------------------------------------- ingress schemas (wire names)

const MAX_ID = 64;
const MAX_TEXT = 2000;

/** intervals.icu ids are numbers for events and strings for activities: both become text. */
const IcuIdSchema = z.union([z.string().trim().min(1).max(MAX_ID), z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)]).transform(String);
/** A missing field often arrives as `null`: absent and null are the same "unknown". */
const optional = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? undefined);
const Num = optional(z.number().finite());
const Text = (max: number) => optional(z.string().max(max));

export const IcuEventSchema = z.object({
  id: IcuIdSchema,
  category: z.string().max(MAX_ID),
  start_date_local: z.string().max(MAX_ID),
  type: Text(MAX_ID),
  name: Text(MAX_TEXT),
  description: Text(MAX_SCRIPT_LENGTH),
  moving_time: Num,
});

export const IcuActivitySchema = z.object({
  id: IcuIdSchema,
  start_date_local: z.string().max(MAX_ID),
  type: Text(MAX_ID),
  name: Text(MAX_TEXT),
  moving_time: Num,
  elapsed_time: Num,
  distance: Num,
  total_elevation_gain: Num,
  average_heartrate: Num,
  calories: Num,
  source: Text(MAX_ID),
  external_id: Text(256),
  paired_event_id: optional(IcuIdSchema),
});

export const IcuWellnessSchema = z.object({
  id: z.string().max(MAX_ID),
  weight: Num,
  bodyFat: Num,
  steps: Num,
  restingHR: Num,
  hrv: Num,
  sleepSecs: Num,
});

/** Spreads to nothing when the value is absent: the domain types forbid an explicit `undefined`. */
const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

const eventOf = (e: z.infer<typeof IcuEventSchema>): IcuEvent => ({
  id: e.id,
  category: e.category,
  start_date_local: e.start_date_local,
  ...opt("type", e.type),
  ...opt("name", e.name),
  ...opt("description", e.description),
  ...opt("moving_time", e.moving_time),
});

const activityOf = (a: z.infer<typeof IcuActivitySchema>): IcuActivity => ({
  id: a.id,
  start_date_local: a.start_date_local,
  ...opt("type", a.type),
  ...opt("name", a.name),
  ...opt("moving_time", a.moving_time),
  ...opt("elapsed_time", a.elapsed_time),
  ...opt("distance", a.distance),
  ...opt("total_elevation_gain", a.total_elevation_gain),
  ...opt("average_heartrate", a.average_heartrate),
  ...opt("calories", a.calories),
  ...opt("source", a.source),
  ...opt("external_id", a.external_id),
  ...opt("paired_event_id", a.paired_event_id),
});

const wellnessOf = (w: z.infer<typeof IcuWellnessSchema>): IcuWellness => ({
  id: w.id,
  ...opt("weight", w.weight),
  ...opt("bodyFat", w.bodyFat),
  ...opt("steps", w.steps),
  ...opt("restingHR", w.restingHR),
  ...opt("hrv", w.hrv),
  ...opt("sleepSecs", w.sleepSecs),
});

// ---------------------------------------------------------------- reading a response

export type IcuPayloadKind = "events" | "activities" | "wellness";

/** An item (or a whole response) refused at the door, with the payload exactly as it arrived. */
export type IcuQuarantined = Readonly<{ kind: IcuPayloadKind; index: number | null; reason: string; payload: Json }>;

function readList<T>(kind: IcuPayloadKind, input: unknown, schema: z.ZodType<T>, quarantined: IcuQuarantined[]): T[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    quarantined.push({ kind, index: null, reason: "(root): expected a list", payload: toJson(input) });
    return [];
  }
  const out: T[] = [];
  input.forEach((item: unknown, index) => {
    const parsed = schema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
    else quarantined.push({ kind, index, reason: describeIssues(parsed.error), payload: toJson(item) });
  });
  return out;
}

// ---------------------------------------------------------------- records

/** The record id of an imported intervals.icu item: the same key always gives the same id. */
export function icuRecordId(key: string): string {
  return nameUuid(INTERVALS_NAMESPACE, key);
}

export type RecordDraft = Readonly<RecordKey & { data: Json }>;

export type IcuRecordsInput = Readonly<{
  /** Raw JSON of `/athlete/{id}/events?category=WORKOUT`, `/activities` and `/wellness`; absent means not read. */
  events?: unknown;
  activities?: unknown;
  wellness?: unknown;
}>;

export type IcuRecordsOptions = Readonly<{
  /** The user's choice (off by default in the product, SNW-202). */
  importWeight: boolean;
  /** Ids of local sessions already uploaded to intervals.icu. */
  ownExternalIds: ReadonlySet<string>;
  /** The current plan and weigh-ins, as read from the store. */
  plan: readonly PlannedWorkout[];
  weighIns: readonly WeighIn[];
  /** The daily wellness already stored: intervals.icu never overwrites a value typed there (the new one is kept as an alternative). */
  wellness?: readonly DailyWellness[];
  /** Ids of planned workouts the person deleted here (tombstones): an intervals.icu event with such an id is not written back. Nothing is deleted on intervals.icu. */
  deletedPlannedIds?: ReadonlySet<string>;
  /** The date range the events were read for: local workouts missing remotely are reported only inside it. */
  window?: Readonly<{ from: IsoDate; to: IsoDate }>;
}>;

export type IcuRecords = Readonly<{
  /** For `putRecord`: only what is new or different from the store. */
  drafts: readonly RecordDraft[];
  /** Local workouts changed here AND on intervals.icu: left untouched, for the user to decide. */
  conflicts: readonly MergeConflict[];
  /** Ids of local workouts whose intervals.icu event no longer exists (inside `window`): kept, for the user to decide. */
  missingRemote: readonly string[];
  /** Domain values with stable ids, ready to cache once their collections have a bridge (none yet). */
  activities: readonly IcuActivityImport[];
  /** Every activity id of the answer, converted or not: what is there is not missing. */
  activityIds: ReadonlySet<string>;
  /** The activities arrived as a list and every item of it was readable: only then can one be called missing. */
  activitiesComplete: boolean;
  steps: readonly DailySteps[];
  untranslated: readonly IcuUntranslated[];
  quarantined: readonly IcuQuarantined[];
}>;

/** `mergeRemote` names a new remote `intervals:<externalId>`; a record needs a UUID, the name-based one of the same event. */
function withRecordId(w: PlannedWorkout, known: ReadonlySet<string>): Result<PlannedWorkout, string> {
  if (known.has(w.id) || w.externalId === undefined) return ok(w);
  const made = createPlannedWorkout({ ...w, id: icuRecordId(icuKey("event", w.externalId)) });
  return made.ok ? made : err(`planned workout ${w.externalId}: ${made.error}`);
}

function draftIfChanged(collection: string, id: string, data: Json, before: Json | undefined): RecordDraft | null {
  return before !== undefined && canonicalJson(before) === canonicalJson(data) ? null : { collection, id, data };
}

/**
 * Turns one read of intervals.icu into record drafts and domain values. Fails (one line) only when the plan cannot be
 * merged at all, for example when the stored plan holds the same intervals.icu event twice.
 */
export function icuToRecords(input: IcuRecordsInput, options: IcuRecordsOptions): Result<IcuRecords, string> {
  const quarantined: IcuQuarantined[] = [];
  const events: IcuEvent[] = readList("events", input.events, IcuEventSchema, quarantined).map(eventOf);
  const activities: IcuActivity[] = readList("activities", input.activities, IcuActivitySchema, quarantined).map(activityOf);
  const wellness: IcuWellness[] = readList("wellness", input.wellness, IcuWellnessSchema, quarantined).map(wellnessOf);

  const read = fromIntervals(
    { events, activities, wellness },
    { idOf: icuRecordId, importWeight: options.importWeight, ownExternalIds: options.ownExternalIds, weighIns: options.weighIns, ...(options.wellness === undefined ? {} : { storedWellness: options.wellness }) },
  );

  const drafts: RecordDraft[] = [];
  const refuse = (collection: string, data: Json, reason: string): void => {
    quarantined.push({ kind: collection === "weigh_ins" || collection === "daily_wellness" ? "wellness" : "events", index: null, reason, payload: data });
  };
  const emit = (collection: "planned_workouts" | "weigh_ins" | "daily_wellness", id: string, data: Json, before: Json | undefined): void => {
    // The bridge's own schema is the last gate: a draft it would refuse never reaches the store.
    const check = (collection === "daily_wellness" ? WELLNESS_COLLECTION_SCHEMAS : TRAINING_COLLECTION_SCHEMAS)[collection]?.safeParse(data);
    if (check !== undefined && !check.success) return refuse(collection, data, `${collection}: ${describeIssues(check.error)}`);
    const draft = draftIfChanged(collection, id, data, before);
    if (draft !== null) drafts.push(draft);
  };

  let conflicts: readonly MergeConflict[] = [];
  let missingRemote: readonly string[] = [];
  if (input.events !== undefined) {
    const merged = mergeRemote(options.plan, read.remoteWorkouts, options.window);
    if (!merged.ok) return err(`planned workouts: ${merged.error}`);
    conflicts = merged.value.conflicts;
    missingRemote = merged.value.missingRemote;
    const before = new Map(options.plan.map((w) => [w.id, plannedWorkoutToData(w)]));
    const known = new Set(before.keys());
    for (const w of merged.value.plan) {
      const keyed = withRecordId(w, known);
      if (!keyed.ok) {
        refuse("planned_workouts", plannedWorkoutToData(w), keyed.error);
        continue;
      }
      if (options.deletedPlannedIds?.has(keyed.value.id) === true) continue;
      emit("planned_workouts", keyed.value.id, plannedWorkoutToData(keyed.value), before.get(keyed.value.id));
    }
  }

  const storedWeighIns = new Map(options.weighIns.map((w) => [w.id, weighInToData(w)]));
  for (const w of read.weighIns) emit("weigh_ins", w.id, weighInToData(w), storedWeighIns.get(w.id));
  const storedWellness = new Map((options.wellness ?? []).map((w) => [w.id, dailyWellnessToData(w)]));
  for (const w of read.wellness) emit("daily_wellness", w.id, dailyWellnessToData(w), storedWellness.get(w.id));

  return ok(
    Object.freeze({
      drafts: Object.freeze(drafts),
      conflicts,
      missingRemote,
      activities: read.activities,
      activityIds: new Set(activities.map((a) => a.id)),
      activitiesComplete: Array.isArray(input.activities) && !quarantined.some((q) => q.kind === "activities"),
      steps: read.steps,
      untranslated: read.untranslated,
      quarantined: Object.freeze(quarantined),
    }),
  );
}
