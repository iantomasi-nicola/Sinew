import { err, ok, type Result } from "./result";

/**
 * Undo/redo for any immutable state (a `PlanItem[]`, a `PlannedWorkout[]`, ...), as plain data.
 * Every function returns a new history and never changes its input. Labels are data (a code, a record),
 * never interface text: the screen words «Annulla: sposta lunedì → domenica» from `undoLabel`.
 */
export type HistoryStep<T, L> = Readonly<{
  /** The state this step stands for. */
  state: T;
  /** The action that PRODUCED `state`; `undefined` only for the first state ever. */
  label: L | undefined;
}>;

export type History<T, L = string> = Readonly<{
  /** Older states, oldest first; never longer than `limit`. */
  past: readonly HistoryStep<T, L>[];
  present: HistoryStep<T, L>;
  /** States undone, the next one to redo first. */
  future: readonly HistoryStep<T, L>[];
  /** How many undo steps are kept. */
  limit: number;
}>;

export type HistoryError = "invalid-limit";

/** A step that may refuse: the batch stops at the first refusal and nothing changes. */
export type Edit<T, E> = (state: T) => Result<T, E>;

export const DEFAULT_HISTORY_LIMIT = 50;

export function createHistory<T, L = string>(initial: T, limit: number = DEFAULT_HISTORY_LIMIT): Result<History<T, L>, HistoryError> {
  if (!Number.isInteger(limit) || limit < 1) return err("invalid-limit");
  return ok(Object.freeze({ past: Object.freeze([]), present: Object.freeze({ state: initial, label: undefined }), future: Object.freeze([]), limit }));
}

export function canUndo<T, L>(history: History<T, L>): boolean {
  return history.past.length > 0;
}

export function canRedo<T, L>(history: History<T, L>): boolean {
  return history.future.length > 0;
}

/** The label of the action `undo` would take back; `undefined` when there is nothing to undo. */
export function undoLabel<T, L>(history: History<T, L>): L | undefined {
  return canUndo(history) ? history.present.label : undefined;
}

/** The label of the action `redo` would bring back; `undefined` when there is nothing to redo. */
export function redoLabel<T, L>(history: History<T, L>): L | undefined {
  return history.future[0]?.label;
}

/** The state to show now. */
export function currentState<T, L>(history: History<T, L>): T {
  return history.present.state;
}

/** Records `state` as the result of the action `label`. Whatever could be redone is discarded. */
export function push<T, L>(history: History<T, L>, state: T, label: L): History<T, L> {
  const past = [...history.past, history.present].slice(-history.limit);
  return Object.freeze({
    past: Object.freeze(past),
    present: Object.freeze({ state, label }),
    future: Object.freeze([]),
    limit: history.limit,
  });
}

/** Goes back one step; with nothing to undo the same history is returned. */
export function undo<T, L>(history: History<T, L>): History<T, L> {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return Object.freeze({
    past: Object.freeze(history.past.slice(0, -1)),
    present: previous,
    future: Object.freeze([history.present, ...history.future]),
    limit: history.limit,
  });
}

/** Goes forward one step; with nothing to redo the same history is returned. */
export function redo<T, L>(history: History<T, L>): History<T, L> {
  const next = history.future[0];
  if (next === undefined) return history;
  return Object.freeze({
    past: Object.freeze([...history.past, history.present].slice(-history.limit)),
    present: next,
    future: Object.freeze(history.future.slice(1)),
    limit: history.limit,
  });
}

/**
 * Applies several edits in order and records ONE step: a single undo takes them all back.
 * If an edit refuses, its error is returned and the history is untouched. With no edits the same history is returned.
 */
export function batch<T, L, E>(history: History<T, L>, label: L, edits: readonly Edit<T, E>[]): Result<History<T, L>, E> {
  if (edits.length === 0) return ok(history);
  let state = history.present.state;
  for (const edit of edits) {
    const next = edit(state);
    if (!next.ok) return next;
    state = next.value;
  }
  return ok(push(history, state, label));
}
