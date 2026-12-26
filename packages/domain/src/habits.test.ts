import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { createMealLogEntry, type MealLogEntry } from "./checkin";
import { habitFrequencies, habitsForSlot, habitsForSlots, lastDays, usualAt } from "./habits";
import type { PlanRef } from "./mealplan";
import { createQuantity, type Unit } from "./quantity";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const food = (foodId: string, amount: number, unit: Unit = "g"): PlanRef => {
  const q = createQuantity(amount, unit);
  if (!q.ok) throw new Error("quantity");
  return { kind: "food", foodId, quantity: q.value };
};
const recipe = (recipeId: string, servings: number): PlanRef => ({ kind: "recipe", recipeId, servings });
let n = 0;
const entry = (d: string, slot: string, ref: PlanRef): MealLogEntry => {
  n += 1;
  const made = createMealLogEntry({ id: `e${n}`, day: day(d), slot, ref });
  if (!made.ok) throw new Error(String(made.error));
  return made.value;
};
const WINDOW = { from: day("2026-10-01"), to: day("2026-10-31") };

describe("habitFrequencies", () => {
  const log = [
    entry("2026-10-01", "breakfast", food("oats", 80)),
    entry("2026-10-02", "breakfast", food("oats", 80)),
    entry("2026-10-02", "snack", food("oats", 40)),
    entry("2026-10-03", "lunch", recipe("pasta", 1)),
    entry("2026-10-05", "lunch", recipe("pasta", 2)),
    entry("2026-09-30", "lunch", food("rice", 100)),
  ];

  it("counts entries and distinct days inside the window, most used first", () => {
    const r = habitFrequencies(log, WINDOW);
    expect(r).toEqual({
      ok: true,
      value: [
        { kind: "food", id: "oats", entries: 3, days: 2, lastDay: "2026-10-02" },
        { kind: "recipe", id: "pasta", entries: 2, days: 2, lastDay: "2026-10-05" },
      ],
    });
  });

  it("does not depend on the order of the log", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(log, { minLength: log.length }), (shuffled) => {
        expect(habitFrequencies(shuffled, WINDOW)).toEqual(habitFrequencies(log, WINDOW));
      }),
    );
  });

  it("refuses a window that ends before it starts and answers an empty log with nothing", () => {
    expect(habitFrequencies(log, { from: day("2026-10-10"), to: day("2026-10-09") })).toEqual({ ok: false, error: "invalid-window" });
    expect(habitFrequencies([], WINDOW)).toEqual({ ok: true, value: [] });
  });
});

describe("habitsForSlot", () => {
  const log = [
    entry("2026-10-01", "Breakfast", food("oats", 60)),
    entry("2026-10-02", "breakfast", food("oats", 80)),
    entry("2026-10-03", "breakfast", food("oats", 100)),
    entry("2026-10-04", "breakfast", food("oats", 1, "piece")),
    entry("2026-10-04", "breakfast", food("yogurt", 150)),
    entry("2026-10-05", "breakfast", recipe("pancakes", 2)),
    entry("2026-10-06", "breakfast", recipe("pancakes", 1)),
    entry("2026-10-06", "dinner", food("rice", 90)),
  ];

  it("suggests the usual amount (a value really logged, in the unit used most) and ignores other slots and case", () => {
    const r = habitsForSlot(log, "breakfast", WINDOW, 5);
    expect(r.ok && r.value.map((s) => s.ref)).toEqual([
      { kind: "food", foodId: "oats", quantity: expect.objectContaining({ amount: 80, unit: "g" }) },
      { kind: "recipe", recipeId: "pancakes", servings: 1 },
      { kind: "food", foodId: "yogurt", quantity: expect.objectContaining({ amount: 150, unit: "g" }) },
    ]);
  });

  it("returns at most `limit` and rejects a bad limit or window", () => {
    const r = habitsForSlot(log, "breakfast", WINDOW, 1);
    expect(r.ok && r.value).toHaveLength(1);
    expect(habitsForSlot(log, "breakfast", WINDOW, 0)).toEqual({ ok: false, error: "invalid-limit" });
    expect(habitsForSlot(log, "breakfast", WINDOW, 1.5)).toEqual({ ok: false, error: "invalid-limit" });
    expect(habitsForSlot(log, "breakfast", { from: day("2026-10-09"), to: day("2026-10-01") }, 3)).toEqual({ ok: false, error: "invalid-window" });
  });

  it("suggests nothing for a slot never used", () => {
    expect(habitsForSlot(log, "brunch", WINDOW, 3)).toEqual({ ok: true, value: [] });
  });

  it("every suggested amount is one the athlete really logged", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 500 }), { minLength: 1, maxLength: 12 }), (amounts) => {
        const rows = amounts.map((a, i) => entry(`2026-10-${String(1 + (i % 28)).padStart(2, "0")}`, "lunch", food("x", a)));
        const r = habitsForSlot(rows, "lunch", WINDOW, 1);
        const ref = r.ok ? r.value[0]?.ref : undefined;
        expect(ref?.kind === "food" && amounts.includes(ref.quantity.amount)).toBe(true);
      }),
    );
  });
});

describe("lastDays", () => {
  it("ends today and includes it", () => {
    expect(lastDays(day("2026-10-27"), 7)).toEqual({ ok: true, value: { from: day("2026-10-21"), to: day("2026-10-27") } });
    expect(lastDays(day("2026-10-27"), 0)).toEqual({ ok: false, error: "invalid-window" });
  });
});

describe("usualAt: what is eaten most around one time of the day", () => {
  const log = [
    entry("2026-10-01", "breakfast", food("oats", 80)),
    entry("2026-10-02", "breakfast", food("oats", 60)),
    entry("2026-10-03", "breakfast", food("oats", 80)),
    entry("2026-10-04", "lunch", food("oats", 100)),
    entry("2026-10-04", "lunch", food("rice", 90)),
    entry("2026-10-05", "lunch", food("rice", 90)),
    entry("2026-09-01", "breakfast", food("toast", 50)),
    entry("2026-09-02", "breakfast", food("toast", 50)),
    entry("2026-09-03", "breakfast", food("toast", 50)),
  ];

  it("the most logged food of the meals the hour touches, in the amount usually eaten", () => {
    // Breakfast alone: oats three times, the usual amount is the lower median of 80, 60, 80 = 80.
    expect(usualAt(log, ["breakfast"], WINDOW, 3)).toEqual({ ok: true, value: { ref: food("oats", 80), entries: 3, lastDay: "2026-10-03" } });
    // Breakfast and lunch together: oats four times beats rice twice.
    const both = usualAt(log, ["breakfast", "lunch"], WINDOW, 3);
    expect(both.ok && both.value?.ref).toMatchObject({ kind: "food", foodId: "oats" });
    expect(both.ok && both.value?.entries).toBe(4);
  });

  it("proposes nothing below the minimum: two coincidences are not a habit, and nothing logged is null", () => {
    expect(usualAt(log, ["lunch"], WINDOW, 3)).toEqual({ ok: true, value: null });
    expect(usualAt([], ["lunch"], WINDOW, 3)).toEqual({ ok: true, value: null });
  });

  it("only looks inside the window", () => {
    expect(usualAt(log, ["breakfast"], { from: day("2026-09-01"), to: day("2026-09-30") }, 3)).toMatchObject({ ok: true, value: { entries: 3 } });
    expect(usualAt(log, ["breakfast"], { from: day("2026-11-01"), to: day("2026-11-30") }, 3)).toEqual({ ok: true, value: null });
  });

  it("does not depend on the order of the log, and habitsForSlot is the one-meal case", () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(log, { minLength: log.length }), (shuffled) => {
        expect(usualAt(shuffled, ["breakfast", "lunch"], WINDOW, 3)).toEqual(usualAt(log, ["breakfast", "lunch"], WINDOW, 3));
      }),
    );
    expect(habitsForSlot(log, "lunch", WINDOW, 5)).toEqual(habitsForSlots(log, ["lunch"], WINDOW, 5));
  });

  it("refuses a minimum that is not a positive whole number", () => {
    expect(usualAt(log, ["lunch"], WINDOW, 0)).toEqual({ ok: false, error: "invalid-limit" });
  });
});
