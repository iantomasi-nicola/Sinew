import { canRedo, canUndo, createHistory, err, ok, push, redo, undo, type History, type PlannedWorkout, type Result, type TrainingPlanError } from "@sinew/domain";
import { plannedWorkoutToData } from "@sinew/data";
import { changesBetween, type Action, type Changes, type Edit } from "./training";

/*
  Undo and redo of the training plan, over the History of the domain, the same scheme as the Meal Plan. The history keeps whole snapshots,
  but undoing writes ONLY the workouts that step changed (`changesBetween` of two neighbours), so something another device changed in the
  meantime is never overwritten. Before each new action the history is aligned with what the store holds now.
*/

export type PlanHistory = History<readonly PlannedWorkout[], Action>;

export interface Step {
  readonly history: PlanHistory;
  /** What to write to the store for this step. */
  readonly changes: Changes;
}

const keyOf = (list: readonly PlannedWorkout[]): string => JSON.stringify(list.map((w) => JSON.stringify(plannedWorkoutToData(w))).sort());

function fresh(live: readonly PlannedWorkout[]): PlanHistory {
  const made = createHistory<readonly PlannedWorkout[], Action>(live);
  if (!made.ok) throw new Error("the default history limit is valid");
  return made.value;
}

/** Applies `edit` to what the store holds now and records ONE step. If the edit refuses, nothing changes. */
export function perform(history: PlanHistory | null, live: readonly PlannedWorkout[], action: Action, edit: Edit): Result<Step, TrainingPlanError> {
  const edited = edit(live);
  if (!edited.ok) return err(edited.error);
  const base = history ?? fresh(live);
  const aligned: PlanHistory = keyOf(base.present.state) === keyOf(live) ? base : Object.freeze({ ...base, present: Object.freeze({ state: live, label: base.present.label }), future: Object.freeze([]) });
  return ok({ history: push(aligned, edited.value, action), changes: changesBetween(live, edited.value) });
}

export function undoStep(history: PlanHistory | null): Step | null {
  if (history === null || !canUndo(history)) return null;
  const back = undo(history);
  return { history: back, changes: changesBetween(history.present.state, back.present.state) };
}

export function redoStep(history: PlanHistory | null): Step | null {
  if (history === null || !canRedo(history)) return null;
  const forward = redo(history);
  return { history: forward, changes: changesBetween(history.present.state, forward.present.state) };
}
