import {
  activityToData,
  checkRecord, ensureSchemas,
  goalToData,
  personalRecordToData,
  recordDismissalToData,
  plannedWorkoutToData,
  putRecord,
  putRecords,
  removeRecord,
  SCRIPT_REFERENCES_COLLECTION,
  SCRIPT_REFERENCES_ID,
  scriptReferencesToData,
  sessionEffortToData,
  type DataContext,
  type ScriptReferences,
  type StoredRecord,
} from "@sinew/data";
import { createSessionEffort, err, ok, type Activity, type Goal, type PersonalRecord, type RecordDismissal, type PlannedWorkout, type Result, type SessionEffort } from "@sinew/domain";
import { EFFORTS } from "./load";
import type { Changes } from "./training";

/*
  Everything the training screens WRITE. The week is edited as a list in memory (so it can be undone) and what is stored is only the
  difference: new or changed workouts are written, removed ones become tombstones (other devices must learn of them), all in ONE atomic write.
*/

const PLANNED = "planned_workouts";

type WriteFailure = { readonly code: string; readonly reason?: string };
const reason = (error: WriteFailure): string => error.reason ?? error.code;

export async function commit(ctx: DataContext, changes: Changes): Promise<Result<true, string>> {
  await ensureSchemas(ctx);
  const records: StoredRecord[] = [];
  for (const w of changes.put) {
    const checked = checkRecord(ctx, { collection: PLANNED, id: w.id, data: plannedWorkoutToData(w), hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`${PLANNED}/${w.id}: ${checked.error}`);
    records.push(checked.value);
  }
  for (const id of changes.remove) {
    const current = await ctx.store.get({ collection: PLANNED, id });
    if (current === undefined || current.deleted) continue;
    records.push({ collection: PLANNED, id, data: null, hlc: ctx.clock.tick(), deleted: true });
  }
  if (records.length === 0) return ok(true);
  const outcomes = await ctx.store.write(records);
  // «stale» means a newer version of the same record is already here (another device acted at the same moment).
  return outcomes.every((o) => o === "written") ? ok(true) : err("stale");
}

export async function savePlanned(ctx: DataContext, workout: PlannedWorkout): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: PLANNED, id: workout.id }, plannedWorkoutToData(workout));
  return written.ok ? ok(true) : err(reason(written.error));
}

/** The activity and, when the person said it, how hard it was: two records, one atomic write. */
export async function saveActivity(ctx: DataContext, activity: Activity, rpe: number | null): Promise<Result<true, string>> {
  const { id } = activity;
  const written = await putRecords(ctx, [
    { key: { collection: "activities", id }, data: activityToData(activity) },
    ...(rpe === null ? [] : [{ key: { collection: EFFORTS, id }, data: sessionEffortToData({ id, rpe }) }]),
  ]);
  return written.ok ? ok(true) : err(reason(written.error));
}

export async function saveEffort(ctx: DataContext, effort: SessionEffort): Promise<Result<true, string>> {
  const made = createSessionEffort(effort);
  if (!made.ok) return err(made.error);
  const written = await putRecord(ctx, { collection: EFFORTS, id: made.value.id }, sessionEffortToData(made.value));
  return written.ok ? ok(true) : err(reason(written.error));
}

export async function saveRecord(ctx: DataContext, record: PersonalRecord): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "personal_records", id: record.id }, personalRecordToData(record));
  return written.ok ? ok(true) : err(reason(written.error));
}

/** «No» to a record suggestion, remembered so the same value is not proposed again. */
export async function saveDismissal(ctx: DataContext, dismissal: RecordDismissal): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "record_dismissals", id: dismissal.id }, recordDismissalToData(dismissal));
  return written.ok ? ok(true) : err(reason(written.error));
}

export async function saveGoal(ctx: DataContext, goal: Goal): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "goals", id: goal.id }, goalToData(goal));
  return written.ok ? ok(true) : err(reason(written.error));
}

/** Deleting is a tombstone, so «Annulla» is writing the same value back (`save…` with the value that was removed). */
export async function removeFrom(ctx: DataContext, collection: "activities" | "personal_records" | "record_dismissals" | "goals" | typeof EFFORTS, id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection, id });
  return removed.ok || removed.error.code === "not-found" ? ok(true) : err(removed.error.code);
}

/** The editor's reference values as the one `script_references` record; with none left the record is removed (reset = delete). */
export async function saveReferences(ctx: DataContext, refs: ScriptReferences): Promise<Result<true, string>> {
  const key = { collection: SCRIPT_REFERENCES_COLLECTION, id: SCRIPT_REFERENCES_ID };
  if (Object.keys(refs).length === 0) {
    const removed = await removeRecord(ctx, key);
    return removed.ok || removed.error.code === "not-found" ? ok(true) : err(removed.error.code);
  }
  const written = await putRecord(ctx, key, scriptReferencesToData(refs));
  return written.ok ? ok(true) : err(reason(written.error));
}
