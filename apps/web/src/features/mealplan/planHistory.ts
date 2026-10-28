import { canRedo, canUndo, createHistory, err, ok, push, redo, undo, type History, type PlanError, type PlanItem, type Result } from "@sinew/domain";
import { changesBetween, type Action, type Changes } from "./mealplan";

/*
  Undo and redo of the plan, over the History of the domain. The history keeps whole snapshots, but undoing writes ONLY the items
  that step changed (`changesBetween` of two neighbours), so something another device changed in the meantime is never overwritten.
  Before each new action the history is aligned with what the store holds now.
*/

export type PlanHistory = History<readonly PlanItem[], Action>;

export interface Step {
  readonly history: PlanHistory;
  /** What to write to the store for this step. */
  readonly changes: Changes;
}

function sameList(a: readonly PlanItem[], b: readonly PlanItem[]): boolean {
  return a.length === b.length && JSON.stringify([...a].map((i) => [i.id, i.day, i.slot, i.ref, i.locked ?? false]).sort()) === JSON.stringify([...b].map((i) => [i.id, i.day, i.slot, i.ref, i.locked ?? false]).sort());
}

function fresh(live: readonly PlanItem[]): PlanHistory {
  const made = createHistory<readonly PlanItem[], Action>(live);
  if (!made.ok) throw new Error("the default history limit is valid");
  return made.value;
}

/** Applies `edit` to what the store holds now and records ONE step. If the edit refuses, nothing changes. */
export function perform(
  history: PlanHistory | null,
  live: readonly PlanItem[],
  action: Action,
  edit: (items: readonly PlanItem[]) => Result<readonly PlanItem[], PlanError>,
): Result<Step, PlanError> {
  const edited = edit(live);
  if (!edited.ok) return err(edited.error);
  const base = history ?? fresh(live);
  const aligned: PlanHistory = sameList(base.present.state, live) ? base : Object.freeze({ ...base, present: Object.freeze({ state: live, label: base.present.label }), future: Object.freeze([]) });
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
