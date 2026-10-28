import {
  activityToData,
  checkRecord,
  goalToData,
  personalRecordToData,
  plannedWorkoutToData,
  putRecord,
  removeRecord,
  type DataContext,
  type StoredRecord,
} from "@sinew/data";
import { err, ok, type Activity, type Goal, type PersonalRecord, type PlannedWorkout, type Result } from "@sinew/domain";
import type { Changes } from "./training";

/*
  Everything the training screens WRITE. The week is edited as a list in memory (so it can be undone) and what is stored is only the
  difference: new or changed workouts are written, removed ones become tombstones (other devices must learn of them), all in ONE atomic write.
*/

const PLANNED = "planned_workouts";

type WriteFailure = { readonly code: string; readonly reason?: string };
const reason = (error: WriteFailure): string => error.reason ?? error.code;

export async function commit(ctx: DataContext, changes: Changes): Promise<Result<true, string>> {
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

export async function saveActivity(ctx: DataContext, activity: Activity): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "activities", id: activity.id }, activityToData(activity));
  return written.ok ? ok(true) : err(reason(written.error));
}

export async function saveRecord(ctx: DataContext, record: PersonalRecord): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "personal_records", id: record.id }, personalRecordToData(record));
  return written.ok ? ok(true) : err(reason(written.error));
}

export async function saveGoal(ctx: DataContext, goal: Goal): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "goals", id: goal.id }, goalToData(goal));
  return written.ok ? ok(true) : err(reason(written.error));
}

/** Deleting is a tombstone, so «Annulla» is writing the same value back (`save…` with the value that was removed). */
export async function removeFrom(ctx: DataContext, collection: "activities" | "personal_records" | "goals", id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection, id });
  return removed.ok || removed.error.code === "not-found" ? ok(true) : err(removed.error.code);
}
