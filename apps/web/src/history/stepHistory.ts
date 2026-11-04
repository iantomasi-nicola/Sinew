import { canRedo, canUndo, createHistory, err, ok, push, redo, undo, type History, type Result } from "@sinew/domain";

/*
  Undo and redo of a plan (the meals, the workouts), over the History of the domain, written ONCE. The history keeps whole snapshots,
  but undoing writes ONLY the items that step changed (`changesBetween` of two neighbours), so something another device changed in
  the meantime is never overwritten. Before each new action the history is aligned with what the store holds now.
*/

export interface StepKit<T, A, E, C> {
  /** Applies `edit` to what the store holds now and records ONE step. If the edit refuses, nothing changes. */
  readonly perform: (
    history: History<readonly T[], A> | null,
    live: readonly T[],
    action: A,
    edit: (items: readonly T[]) => Result<readonly T[], E>,
  ) => Result<{ readonly history: History<readonly T[], A>; readonly changes: C }, E>;
  readonly undoStep: (history: History<readonly T[], A> | null) => { readonly history: History<readonly T[], A>; readonly changes: C } | null;
  readonly redoStep: (history: History<readonly T[], A> | null) => { readonly history: History<readonly T[], A>; readonly changes: C } | null;
}

/** `same`: whether two lists are the same plan (order does not matter); `changesBetween`: what to write to turn one into the other. */
export function createStepKit<T, A, E, C>(rules: {
  readonly same: (a: readonly T[], b: readonly T[]) => boolean;
  readonly changesBetween: (from: readonly T[], to: readonly T[]) => C;
}): StepKit<T, A, E, C> {
  type H = History<readonly T[], A>;
  const fresh = (live: readonly T[]): H => {
    const made = createHistory<readonly T[], A>(live);
    if (!made.ok) throw new Error("the default history limit is valid");
    return made.value;
  };
  return {
    perform(history, live, action, edit) {
      const edited = edit(live);
      if (!edited.ok) return err(edited.error);
      const base = history ?? fresh(live);
      const aligned: H = rules.same(base.present.state, live) ? base : Object.freeze({ ...base, present: Object.freeze({ state: live, label: base.present.label }), future: Object.freeze([]) });
      return ok({ history: push(aligned, edited.value, action), changes: rules.changesBetween(live, edited.value) });
    },
    undoStep(history) {
      if (history === null || !canUndo(history)) return null;
      const back = undo(history);
      return { history: back, changes: rules.changesBetween(history.present.state, back.present.state) };
    },
    redoStep(history) {
      if (history === null || !canRedo(history)) return null;
      const forward = redo(history);
      return { history: forward, changes: rules.changesBetween(history.present.state, forward.present.state) };
    },
  };
}
