import {
  changeWorkout,
  copyWorkout,
  createPlannedWorkout,
  err,
  loadByDay,
  moveWorkout,
  ok,
  removeWorkout,
  swapDays,
  weekOf,
  type DayLoad,
  type IsoDate,
  type PlannedWorkout,
  type Result,
  type TrainingPlanError,
} from "@sinew/domain";
import { plannedWorkoutToData } from "@sinew/data";

/*
  The model of the training week. It is a PURE view over the plan of the domain: it never writes, and nothing it returns is stored.
  The plan is edited as a list in memory (so a step can be undone) with the operations of `@sinew/domain` (`moveWorkout`, `copyWorkout`,
  `swapDays`, `removeWorkout`, `changeWorkout`); what is stored is only the difference (`changesBetween`).
*/

/** The sports Sinew knows by name (the same keys as intervals.icu's mapping); a plan may hold any other text, which is shown as it is. */
export const SPORTS = ["running", "cycling", "swimming", "walking", "hiking", "strength", "calisthenics", "rowing"] as const;
export type Sport = (typeof SPORTS)[number];

export const isStrengthSport = (sport: string): boolean => sport === "strength" || sport === "calisthenics";

export const isKnownSport = (sport: string): sport is Sport => (SPORTS as readonly string[]).includes(sport);

export type Action =
  | { readonly kind: "move"; readonly name: string; readonly to: IsoDate }
  | { readonly kind: "copy"; readonly name: string; readonly to: IsoDate }
  | { readonly kind: "remove"; readonly name: string }
  | { readonly kind: "lock" | "unlock"; readonly name: string }
  | { readonly kind: "move-day"; readonly from: IsoDate; readonly to: IsoDate }
  | { readonly kind: "copy-day"; readonly from: IsoDate; readonly to: IsoDate }
  | { readonly kind: "swap-days"; readonly a: IsoDate; readonly b: IsoDate };

export interface Changes {
  readonly put: readonly PlannedWorkout[];
  readonly remove: readonly string[];
}

export type Edit = (plan: readonly PlannedWorkout[]) => Result<readonly PlannedWorkout[], TrainingPlanError>;

const dataKey = (w: PlannedWorkout): string => JSON.stringify(plannedWorkoutToData(w));

/** What it takes to turn `from` into `to`: only the workouts that differ, so an undo never touches what it did not change. */
export function changesBetween(from: readonly PlannedWorkout[], to: readonly PlannedWorkout[]): Changes {
  const before = new Map(from.map((w) => [w.id, dataKey(w)]));
  const after = new Set(to.map((w) => w.id));
  return {
    put: to.filter((w) => before.get(w.id) !== dataKey(w)),
    remove: from.filter((w) => !after.has(w.id)).map((w) => w.id),
  };
}

export const isEmpty = (changes: Changes): boolean => changes.put.length === 0 && changes.remove.length === 0;

/** The workouts of one day, in the order the plan gives them (timed first). */
export function workoutsOn(plan: readonly PlannedWorkout[], day: IsoDate): readonly PlannedWorkout[] {
  return [...plan.filter((w) => w.day === day)].sort((a, b) => (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") || a.id.localeCompare(b.id));
}

export interface DayModel {
  readonly day: IsoDate;
  readonly workouts: readonly PlannedWorkout[];
  readonly load: DayLoad;
}

/** Seven entries, Monday to Sunday, from the plan's own `weekOf` and `loadByDay`. A bad Monday gives an empty week, never a crash. */
export function buildWeek(plan: readonly PlannedWorkout[], monday: IsoDate): readonly DayModel[] {
  const week = weekOf(plan, monday);
  const loads = loadByDay(plan, monday);
  if (!week.ok || !loads.ok) return [];
  return loads.value.map((load) => ({ day: load.day, workouts: week.value.filter((w) => w.day === load.day), load }));
}

// ---------------------------------------------------------------------------------------------------- whole-day edits

function chain(plan: readonly PlannedWorkout[], steps: readonly Edit[]): Result<readonly PlannedWorkout[], TrainingPlanError> {
  let current = plan;
  for (const step of steps) {
    const next = step(current);
    if (!next.ok) return next;
    current = next.value;
  }
  return ok(current);
}

/** Every workout of `from` moves to `to`; one locked workout refuses the whole move. */
export function moveDay(plan: readonly PlannedWorkout[], from: IsoDate, to: IsoDate): Result<readonly PlannedWorkout[], TrainingPlanError> {
  if (from === to) return err("same-day");
  const ids = plan.filter((w) => w.day === from).map((w) => w.id);
  return chain(plan, ids.map((id) => (p: readonly PlannedWorkout[]) => moveWorkout(p, id, to)));
}

/** Every workout of `from` is copied to `to`, under the ids given (one per workout). */
export function copyDay(plan: readonly PlannedWorkout[], from: IsoDate, to: IsoDate, newIds: readonly string[]): Result<readonly PlannedWorkout[], TrainingPlanError> {
  const ids = workoutsOn(plan, from).map((w) => w.id);
  if (newIds.length < ids.length) return err("invalid-id");
  return chain(plan, ids.map((id, i) => (p: readonly PlannedWorkout[]) => copyWorkout(p, id, to, newIds[i] ?? "")));
}

export const swapWeekDays = swapDays;

export const removeOne = (plan: readonly PlannedWorkout[], id: string): Result<readonly PlannedWorkout[], TrainingPlanError> => {
  const removed = removeWorkout(plan, id);
  // A workout that exists on intervals.icu is only removed HERE: Sinew never deletes there (read only), so the pending deletion is not kept.
  return removed.ok ? ok(removed.value.plan) : removed;
};

// ---------------------------------------------------------------------------------------------------- saving from the editor

export interface EditorValues {
  readonly title: string;
  readonly sport: string;
  readonly day: IsoDate;
  /** `HH:MM` or empty. */
  readonly startTime: string;
  readonly script: string;
  /** The duration the script gives when every piece is known; otherwise `undefined` (unknown, never 0). */
  readonly durationSeconds: number | undefined;
}

/** A new local workout. */
export function newWorkout(id: string, values: EditorValues): Result<PlannedWorkout, TrainingPlanError> {
  return createPlannedWorkout({
    id,
    day: values.day,
    ...(values.startTime === "" ? {} : { startTime: values.startTime }),
    title: values.title.trim(),
    sport: values.sport.trim(),
    script: values.script,
    ...(values.durationSeconds === undefined ? {} : { durationSeconds: values.durationSeconds }),
    source: "local",
    sync: "local-only",
  });
}

/**
 * Changes an existing workout to the editor's values. The domain's `changeWorkout` decides what a local edit does to the sync state, but it cannot clear
 * a start time or a duration (a patch with nothing means «keep»), so those are rebuilt through the factory after it: the workout must not keep a
 * duration that the new script no longer gives.
 */
export function updateWorkout(plan: readonly PlannedWorkout[], id: string, values: EditorValues): Result<readonly PlannedWorkout[], TrainingPlanError> {
  const patched = changeWorkout(plan, id, {
    title: values.title.trim(),
    sport: values.sport.trim(),
    script: values.script,
    ...(values.startTime === "" ? {} : { startTime: values.startTime }),
    ...(values.durationSeconds === undefined ? {} : { durationSeconds: values.durationSeconds }),
  });
  if (!patched.ok) return patched;
  const first = patched.value.find((x) => x.id === id);
  if (first === undefined) return err("unknown-workout");
  const placed = first.day === values.day ? ok(patched.value) : moveWorkout(patched.value, id, values.day);
  if (!placed.ok) return placed;
  const w = placed.value.find((x) => x.id === id);
  if (w === undefined) return err("unknown-workout");
  const clears = (values.startTime === "" && w.startTime !== undefined) || (values.durationSeconds === undefined && w.durationSeconds !== undefined);
  if (!clears) return placed;
  const rebuilt = createPlannedWorkout({
    id: w.id,
    day: w.day,
    ...(values.startTime === "" ? {} : { startTime: values.startTime }),
    title: w.title,
    sport: w.sport,
    script: w.script,
    ...(values.durationSeconds === undefined ? {} : { durationSeconds: values.durationSeconds }),
    ...(w.locked === undefined ? {} : { locked: w.locked }),
    source: w.source,
    ...(w.externalId === undefined ? {} : { externalId: w.externalId }),
    // A local edit of a workout that is on intervals.icu: what is there now differs.
    sync: w.sync === "in-sync" ? "needs-send" : w.sync,
  });
  if (!rebuilt.ok) return rebuilt;
  return ok(placed.value.map((x) => (x.id === id ? rebuilt.value : x)));
}

/** True when the workout was changed here after it came from intervals.icu: Sinew never writes there, so the difference stays on this device. */
export const changedHere = (w: PlannedWorkout): boolean => w.source === "intervals" && w.sync === "needs-send";
