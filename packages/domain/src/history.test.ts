import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { batch, canRedo, canUndo, createHistory, currentState, DEFAULT_HISTORY_LIMIT, push, redo, redoLabel, undo, undoLabel, type History } from "./history";
import { createPlanItem, moveMealDay, swapMealDays, type PlanItem } from "./mealplan";
import { createQuantity } from "./quantity";
import { err, ok, type Result } from "./result";
import { createPlannedWorkout, swapDays, type PlannedWorkout } from "./trainingplan";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const fresh = <T, L = string>(initial: T, limit?: number): History<T, L> => value(createHistory<T, L>(initial, limit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};

function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

describe("createHistory", () => {
  it("starts with nothing to undo or redo", () => {
    const h = fresh(1);
    expect(currentState(h)).toBe(1);
    expect(canUndo(h)).toBe(false);
    expect(canRedo(h)).toBe(false);
    expect(undoLabel(h)).toBeUndefined();
    expect(redoLabel(h)).toBeUndefined();
    expect(h.limit).toBe(DEFAULT_HISTORY_LIMIT);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses the limit %s", (limit) => {
    expect(createHistory(1, limit)).toEqual({ ok: false, error: "invalid-limit" });
  });
});

describe("push, undo, redo", () => {
  it("walks back and forth with the label of the action", () => {
    let h = fresh("a");
    h = push(h, "b", "to-b");
    h = push(h, "c", "to-c");
    expect(currentState(h)).toBe("c");
    expect(undoLabel(h)).toBe("to-c");
    h = undo(h);
    expect(currentState(h)).toBe("b");
    expect(undoLabel(h)).toBe("to-b");
    expect(redoLabel(h)).toBe("to-c");
    h = undo(h);
    expect(currentState(h)).toBe("a");
    expect(canUndo(h)).toBe(false);
    expect(undoLabel(h)).toBeUndefined();
    h = redo(redo(h));
    expect(currentState(h)).toBe("c");
    expect(canRedo(h)).toBe(false);
  });

  it("undo and redo with nothing to do return the very same history", () => {
    const h = fresh(1);
    expect(undo(h)).toBe(h);
    expect(redo(h)).toBe(h);
  });

  it("a push after an undo drops the redo branch", () => {
    let h = push(push(fresh(0), 1, "one"), 2, "two");
    h = undo(h);
    expect(canRedo(h)).toBe(true);
    h = push(h, 9, "nine");
    expect(canRedo(h)).toBe(false);
    expect(redoLabel(h)).toBeUndefined();
    expect(currentState(undo(h))).toBe(1);
  });

  it("keeps at most `limit` undo steps, dropping the oldest", () => {
    let h = fresh(0, 3);
    for (let i = 1; i <= 5; i += 1) h = push(h, i, `to-${i}`);
    expect(h.past).toHaveLength(3);
    h = undo(undo(undo(h)));
    expect(currentState(h)).toBe(2);
    expect(canUndo(h)).toBe(false);
  });

  it("works with a limit of one", () => {
    const h = push(push(fresh("a", 1), "b", "x"), "c", "y");
    expect(currentState(undo(h))).toBe("b");
    expect(canUndo(undo(h))).toBe(false);
  });
});

describe("batch", () => {
  const inc = (n: number) => (s: number): Result<number, string> => ok(s + n);

  it("records one step for several edits: one undo takes all back", () => {
    const h = value(batch(fresh(0), "three", [inc(1), inc(10), inc(100)]));
    expect(currentState(h)).toBe(111);
    expect(h.past).toHaveLength(1);
    expect(undoLabel(h)).toBe("three");
    expect(currentState(undo(h))).toBe(0);
  });

  it("with no edits changes nothing", () => {
    const h = fresh(5);
    expect(value(batch(h, "none", []))).toBe(h);
  });

  it("stops at the first refusal and leaves the history as it was", () => {
    const h = push(fresh(0), 1, "one");
    const refused = batch(h, "bad", [inc(1), (): Result<number, string> => err("nope"), inc(1)]);
    expect(refused).toEqual({ ok: false, error: "nope" });
    expect(currentState(h)).toBe(1);
  });

  it("discards the redo branch like push", () => {
    let h = push(fresh(0), 1, "one");
    h = undo(h);
    h = value(batch(h, "b", [inc(2)]));
    expect(canRedo(h)).toBe(false);
  });
});

describe("properties", () => {
  const labels = fc.array(fc.tuple(fc.integer(), fc.string({ maxLength: 8 })), { maxLength: 20 });

  it("undo after push gives back the previous history while there is room", () => {
    fc.assert(fc.property(fc.integer(), labels, fc.integer({ min: 1, max: 30 }), fc.integer(), fc.string(), (start, steps, limit, next, label) => {
      let h = fresh(start, limit);
      for (const [s, l] of steps) h = push(h, s, l);
      fc.pre(h.past.length < limit);
      expect(undo(push(h, next, label))).toEqual({ ...h, future: [{ state: next, label }] });
      expect(currentState(undo(push(h, next, label)))).toBe(currentState(h));
    }), { seed: 20261107, numRuns: 200 });
  });

  it("undo after push restores the previous state even when the history is full", () => {
    fc.assert(fc.property(fc.integer(), labels, fc.integer({ min: 1, max: 5 }), fc.integer(), (start, steps, limit, next) => {
      let h = fresh(start, limit);
      for (const [s, l] of steps) h = push(h, s, l);
      expect(currentState(undo(push(h, next, "x")))).toBe(currentState(h));
    }), { seed: 20261108, numRuns: 200 });
  });

  it("redo after undo restores the same history", () => {
    fc.assert(fc.property(fc.integer(), labels, fc.integer({ min: 1, max: 30 }), (start, steps, limit) => {
      let h = fresh(start, limit);
      for (const [s, l] of steps) h = push(h, s, l);
      fc.pre(canUndo(h));
      expect(redo(undo(h))).toEqual(h);
    }), { seed: 20261109, numRuns: 200 });
  });

  it("never keeps more than `limit` undo steps and always has a present", () => {
    fc.assert(fc.property(labels, fc.integer({ min: 1, max: 6 }), fc.array(fc.constantFrom("undo", "redo", "push"), { maxLength: 40 }), (steps, limit, ops) => {
      let h = fresh(0, limit);
      for (const [s, l] of steps) h = push(h, s, l);
      let n = 1000;
      for (const op of ops) {
        n += 1;
        h = op === "undo" ? undo(h) : op === "redo" ? redo(h) : push(h, n, "p");
        expect(h.past.length).toBeLessThanOrEqual(limit);
      }
    }), { seed: 20261110, numRuns: 200 });
  });

  it("does not change what it is given", () => {
    const h = deepFreeze(push(push(fresh([1]), [2], "a"), [3], "b"));
    const snapshot = JSON.stringify(h);
    undo(h);
    redo(undo(h));
    push(h, [4], "c");
    value(batch(h, "d", [(s: number[]) => ok([...s, 9])]));
    expect(JSON.stringify(h)).toBe(snapshot);
  });
});

describe("with the meal plan", () => {
  const mon = day("2026-10-26");
  const sun = day("2026-11-01");
  const item = (id: string, d: IsoDate): PlanItem =>
    value(createPlanItem({ id, day: d, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: value(createQuantity(100, "g")) } }));

  it("undoes «move Monday to Sunday» and brings it back", () => {
    const items: readonly PlanItem[] = deepFreeze([item("a", mon), item("b", mon)]);
    let h = fresh<readonly PlanItem[], { action: string; from: IsoDate; to: IsoDate }>(items);
    h = push(h, value(moveMealDay(currentState(h), mon, sun)), { action: "move-day", from: mon, to: sun });
    expect(currentState(h).map((i) => i.day)).toEqual([sun, sun]);
    expect(undoLabel(h)).toEqual({ action: "move-day", from: mon, to: sun });
    h = undo(h);
    expect(currentState(h)).toBe(items);
    h = redo(h);
    expect(currentState(h).map((i) => i.day)).toEqual([sun, sun]);
  });

  it("a batch of two day swaps is one step", () => {
    const items = [item("a", mon), item("b", sun)];
    const h = value(batch(fresh<readonly PlanItem[]>(items), "swap-twice", [
      (s) => swapMealDays(s, mon, sun),
      (s) => swapMealDays(s, mon, sun),
    ]));
    expect(currentState(h)).toEqual(items);
    expect(h.past).toHaveLength(1);
  });
});

describe("with the training plan", () => {
  const mon = day("2026-10-26");
  const sun = day("2026-11-01");
  const workout = (id: string, d: IsoDate): PlannedWorkout =>
    value(createPlannedWorkout({ id, day: d, title: "Easy run", sport: "run", script: "10m z2", source: "local", sync: "local-only" }));

  it("undoes a swap of two days", () => {
    const plan: readonly PlannedWorkout[] = deepFreeze([workout("a", mon), workout("b", sun)]);
    let h = fresh<readonly PlannedWorkout[]>(plan);
    h = push(h, value(swapDays(plan, mon, sun)), "swap-days");
    expect(currentState(h).map((w) => w.day)).toEqual([sun, mon]);
    expect(currentState(undo(h))).toBe(plan);
  });
});
