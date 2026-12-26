import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createFreeIntake } from "./freeintake";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import {
  adherence,
  consumptionFromLog,
  fulfilledByLog,

  createGoal,
  createMealLogEntry,
  isFoodEntry,
  type FoodLogEntry,
  createWeighIn,
  dietReport,
  goalProgress,
  intakeSeries,
  logDayTotals,
  movingAverage,
  weeklyChange,
  weightSeries,
  type Goal,
  type MealLogEntry,
  type WeighIn,
  type WeightPoint,
} from "./checkin";
import { createFood, type Food } from "./food";
import { habitFrequencies } from "./habits";
import { createMoney, createPrice, type Price } from "./money";
import { createPlanItem, planItemNutrients, type PlanItem, type PlanRef } from "./mealplan";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, type Recipe } from "./recipe";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
function errorOf<T, E>(r: Result<T, E>): E {
  if (r.ok) throw new Error("expected an error");
  return r.error;
}
const qty = (amount: number, unit: Unit = "g"): Quantity => value(createQuantity(amount, unit));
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

// Per 100 g. Chicken has NO salt value: unknown, not zero. Oil has no price.
const rice = value(createFood({ id: "rice", name: "Rice", basis: "g", source: "user", per100: { kcal: 360, protein: 8, carbs: 80, fat: 1, fibre: 2, salt: 0.01 } }));
const chicken = value(createFood({ id: "chicken", name: "Chicken", basis: "g", source: "user", per100: { kcal: 120, protein: 22, carbs: 0, fat: 3, fibre: 0 } }));
const oil = value(createFood({ id: "oil", name: "Oil", basis: "g", source: "user", per100: { kcal: 880, protein: 0, carbs: 0, fat: 98 } }));
const foods: ReadonlyMap<string, Food> = new Map([rice, chicken, oil].map((f) => [f.id, f]));
// Pilaf, 2 servings: 150 g rice + 200 g chicken.
const pilaf = value(createRecipe({ id: "pilaf", name: "Pilaf", servings: 2, ingredients: [{ foodId: "rice", quantity: qty(150) }, { foodId: "chicken", quantity: qty(200) }] }));
const recipes: ReadonlyMap<string, Recipe> = new Map([[pilaf.id, pilaf]]);
const price = (cents: number): Price =>
  value(createPrice(value(createMoney(cents, "EUR")), qty(1, "kg"), "user", day("2026-10-01"), true));
// Rice 2.00 EUR/kg, chicken 10.00 EUR/kg, oil unpriced.
const prices: ReadonlyMap<string, Price> = new Map([["rice", price(200)], ["chicken", price(1000)]]);

const food = (foodId: string, grams: number): PlanRef => ({ kind: "food", foodId, quantity: qty(grams) });
const entry = (id: string, d: string, ref: PlanRef, plannedItemId?: string): FoodLogEntry => {
  const made = value(createMealLogEntry({ id, day: day(d), slot: "lunch", ref, ...(plannedItemId === undefined ? {} : { plannedItemId }) }));
  if (!isFoodEntry(made)) throw new Error("expected a food entry");
  return made;
};
const planItem = (id: string, d: string, ref: PlanRef): PlanItem => value(createPlanItem({ id, day: day(d), slot: "lunch", ref }));
const weigh = (id: string, d: string, kg: number): WeighIn =>
  value(createWeighIn({ id, day: day(d), weightKg: kg, source: "manual" }));

// ---------------------------------------------------------------------------------------------
describe("createWeighIn", () => {
  it("keeps the provenance and optional fields, frozen", () => {
    const w = value(createWeighIn({ id: "w1", day: day("2026-03-01"), weightKg: 78.4, bodyFatPercent: 14.5, source: "scale", note: "morning" }));
    expect(w).toEqual({ id: "w1", day: "2026-03-01", weightKg: 78.4, bodyFatPercent: 14.5, source: "scale", note: "morning" });
    expect(Object.isFrozen(w)).toBe(true);
    expect(value(createWeighIn({ id: "w2", day: day("2026-03-01"), weightKg: 80, source: "intervals" }))).not.toHaveProperty("bodyFatPercent");
  });

  it("rejects hostile input", () => {
    const base = { id: "w", day: day("2026-03-01"), weightKg: 80, source: "manual" } as const;
    expect(errorOf(createWeighIn({ ...base, weightKg: Number.NaN }))).toBe("invalid-weight");
    expect(errorOf(createWeighIn({ ...base, weightKg: -3 }))).toBe("invalid-weight");
    expect(errorOf(createWeighIn({ ...base, weightKg: 0 }))).toBe("invalid-weight");
    expect(errorOf(createWeighIn({ ...base, weightKg: Number.POSITIVE_INFINITY }))).toBe("invalid-weight");
    expect(errorOf(createWeighIn({ ...base, bodyFatPercent: 100.1 }))).toBe("invalid-body-fat");
    expect(errorOf(createWeighIn({ ...base, bodyFatPercent: -1 }))).toBe("invalid-body-fat");
    expect(errorOf(createWeighIn({ ...base, bodyFatPercent: Number.NaN }))).toBe("invalid-body-fat");
    expect(value(createWeighIn({ ...base, bodyFatPercent: 0 })).bodyFatPercent).toBe(0);
    expect(errorOf(createWeighIn({ ...base, day: "2026-02-30" as IsoDate }))).toBe("invalid-day");
    expect(errorOf(createWeighIn({ ...base, id: " " }))).toBe("invalid-id");
    expect(errorOf(createWeighIn({ ...base, source: "guess" as "manual" }))).toBe("invalid-source");
  });
});

describe("weightSeries", () => {
  it("gives one point per day, null where nothing was recorded, and the last weigh-in of the day wins", () => {
    const s = value(weightSeries([weigh("a", "2026-03-01", 80), weigh("b", "2026-03-03", 79), weigh("c", "2026-03-03", 78.5)], day("2026-03-01"), day("2026-03-04")));
    expect(s.map((p) => p.weightKg)).toEqual([80, null, 78.5, null]);
    expect(s.map((p) => p.day)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"]);
  });

  it("a weigh-in marked out of protocol stays a record but leaves the series; one with no mark counts (SCI-BC-02, SNW-314)", () => {
    const out = value(createWeighIn({ id: "out", day: day("2026-03-03"), weightKg: 80.9, source: "manual", outOfProtocol: true }));
    expect(out.outOfProtocol).toBe(true);
    expect(weigh("plain", "2026-03-03", 80).outOfProtocol).toBeUndefined();
    const on = (list: readonly WeighIn[]): (number | null)[] => value(weightSeries(list, day("2026-03-03"), day("2026-03-03"))).map((p) => p.weightKg);
    expect(on([out])).toEqual([null]);
    expect(on([weigh("plain", "2026-03-03", 80)])).toEqual([80]);
    // An in-protocol weigh-in of the day wins over an out-of-protocol one, whatever the order.
    expect(on([weigh("plain", "2026-03-03", 80), out])).toEqual([80]);
    expect(on([out, weigh("plain", "2026-03-03", 80)])).toEqual([80]);
    expect(errorOf(createWeighIn({ id: "x", day: day("2026-03-03"), weightKg: 80, source: "manual", outOfProtocol: false as true }))).toBe("invalid-protocol");
  });

  it("a weigh-in read from intervals.icu never sits on top of one typed or taken on the scale, whatever the order", () => {
    const fromIcu = value(createWeighIn({ id: "icu", day: day("2026-03-03"), weightKg: 79.4, source: "intervals" }));
    const typed = weigh("typed", "2026-03-03", 78.9);
    const scale = value(createWeighIn({ id: "scale", day: day("2026-03-03"), weightKg: 78.7, source: "scale" }));
    const on = (list: readonly WeighIn[]): (number | null)[] => value(weightSeries(list, day("2026-03-03"), day("2026-03-03"))).map((p) => p.weightKg);
    expect(on([fromIcu, typed])).toEqual([78.9]);
    expect(on([typed, fromIcu])).toEqual([78.9]);
    // Between the person's own sources the last in input order still wins, as before.
    expect(on([typed, scale, fromIcu])).toEqual([78.7]);
    expect(on([scale, typed, fromIcu])).toEqual([78.9]);
    // intervals.icu alone is used.
    expect(on([fromIcu])).toEqual([79.4]);
  });

  it("ignores weigh-ins out of range and rejects bad ranges", () => {
    expect(value(weightSeries([weigh("a", "2026-02-01", 80)], day("2026-03-01"), day("2026-03-02"))).every((p) => p.weightKg === null)).toBe(true);
    expect(errorOf(weightSeries([], day("2026-03-05"), day("2026-03-01")))).toBe("invalid-range");
    expect(errorOf(weightSeries([], "2026-13-01" as IsoDate, day("2026-03-01")))).toBe("invalid-day");
    expect(errorOf(weightSeries([], day("2000-01-01"), day("2026-01-01")))).toBe("range-too-long");
  });
});

describe("movingAverage", () => {
  // 7 days, 5 weigh-ins: 78 + 78.5 + 77.5 + 78.5 + 78.5 = 391; 391 / 5 = 78.2. Two days empty, not invented.
  const week = value(weightSeries(
    [weigh("a", "2026-03-01", 78), weigh("b", "2026-03-03", 78.5), weigh("c", "2026-03-05", 77.5), weigh("d", "2026-03-06", 78.5), weigh("e", "2026-03-07", 78.5)],
    day("2026-03-01"),
    day("2026-03-07"),
  ));

  it("averages only the days with data and reports samples and coverage", () => {
    const last = value(movingAverage(week, 7)).at(-1);
    expect(last?.average).toBeCloseTo(78.2, 10);
    expect(last?.samples).toBe(5);
    expect(last?.coverage).toBeCloseTo(5 / 7, 10);
  });

  it("uses the full window length for coverage at the start of the series", () => {
    const first = value(movingAverage(week, 7))[0];
    expect(first).toMatchObject({ average: 78, samples: 1 });
    expect(first?.coverage).toBeCloseTo(1 / 7, 10);
  });

  it("has no average (null, not 0) where the window holds no data", () => {
    const empty: readonly WeightPoint[] = [{ day: day("2026-03-01"), weightKg: null }, { day: day("2026-03-02"), weightKg: null }];
    expect(value(movingAverage(empty, 2)).map((p) => [p.average, p.samples, p.coverage])).toEqual([[null, 0, 0], [null, 0, 0]]);
  });

  it("rejects a window that is not a positive integer", () => {
    for (const w of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(errorOf(movingAverage(week, w))).toBe("invalid-window");
  });

  it("stays between the smallest and the largest weight of its window", () => {
    fc.assert(fc.property(
      fc.array(fc.option(fc.integer({ min: 300, max: 1500 }).map((n) => n / 10), { nil: null }), { minLength: 1, maxLength: 40 }),
      fc.integer({ min: 1, max: 14 }),
      (weights, windowDays) => {
        const series: WeightPoint[] = weights.map((weightKg, i) => ({ day: addDays(day("2026-01-01"), i), weightKg }));
        const out = value(movingAverage(series, windowDays));
        out.forEach((p, i) => {
          const inWindow = weights.slice(i + 1 - windowDays < 0 ? 0 : i + 1 - windowDays, i + 1).filter((w): w is number => w !== null);
          expect(p.samples).toBe(inWindow.length);
          expect(p.coverage).toBeGreaterThanOrEqual(0);
          expect(p.coverage).toBeLessThanOrEqual(1);
          if (inWindow.length === 0) {
            expect(p.average).toBeNull();
          } else {
            expect(p.average).toBeGreaterThanOrEqual(inWindow.reduce((a, b) => (a < b ? a : b)) - 1e-9);
            expect(p.average).toBeLessThanOrEqual(inWindow.reduce((a, b) => (a > b ? a : b)) + 1e-9);
          }
        });
      },
    ));
  });
});

describe("weeklyChange", () => {
  // Week 1 (03-01..03-07): 80 on four days -> mean 80. Week 2 (03-08..03-14): 79, 79, 78 -> 236 / 3 = 78.6667.
  const weighIns = [
    weigh("a", "2026-03-01", 80), weigh("b", "2026-03-02", 80), weigh("c", "2026-03-04", 80), weigh("d", "2026-03-06", 80),
    weigh("e", "2026-03-08", 79), weigh("f", "2026-03-10", 79), weigh("g", "2026-03-14", 78),
  ];
  const series = value(weightSeries(weighIns, day("2026-03-01"), day("2026-03-14")));

  it("is the recent mean minus the previous mean when both windows have enough weigh-ins", () => {
    expect(value(weeklyChange(series, { minSamples: 3 }))).toBeCloseTo(236 / 3 - 80, 10);
  });

  it("gives null (no verdict) when a window has fewer than minSamples", () => {
    expect(value(weeklyChange(series, { minSamples: 4 }))).toBeNull(); // recent week has only 3
    expect(value(weeklyChange(series.slice(7), { minSamples: 1 }))).toBeNull(); // no previous week at all
  });

  it("supports another window length and rejects bad parameters", () => {
    // Windows of 2 days: [03-13, 03-14] = {78} and [03-11, 03-12] = no data.
    expect(value(weeklyChange(series, { minSamples: 1, windowDays: 2 }))).toBeNull();
    expect(errorOf(weeklyChange(series, { minSamples: 0 }))).toBe("invalid-min-samples");
    expect(errorOf(weeklyChange(series, { minSamples: 1, windowDays: 0 }))).toBe("invalid-window");
    expect(value(weeklyChange([], { minSamples: 1 }))).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe("createMealLogEntry", () => {
  it("is a distinct, frozen record that may point at a plan item", () => {
    const e = entry("e1", "2026-03-01", food("rice", 100), "p1");
    expect(e).toMatchObject({ id: "e1", day: "2026-03-01", slot: "lunch", plannedItemId: "p1" });
    expect(Object.isFrozen(e)).toBe(true);
    expect(entry("e2", "2026-03-01", food("rice", 100))).not.toHaveProperty("plannedItemId");
  });

  it("rejects hostile input", () => {
    const ok = { id: "e", day: day("2026-03-01"), slot: "lunch", ref: food("rice", 100) };
    expect(errorOf(createMealLogEntry({ ...ok, plannedItemId: " " }))).toBe("invalid-planned-item");
    expect(errorOf(createMealLogEntry({ ...ok, id: "" }))).toBe("invalid-id");
    expect(errorOf(createMealLogEntry({ ...ok, day: "2026-02-30" as IsoDate }))).toBe("invalid-day");
    expect(errorOf(createMealLogEntry({ ...ok, ref: { kind: "food", foodId: "rice", quantity: { amount: -5, unit: "g" } as unknown as Quantity } }))).toBe("invalid-quantity");
    expect(errorOf(createMealLogEntry({ ...ok, ref: { kind: "recipe", recipeId: "pilaf", servings: Number.NaN } }))).toBe("invalid-servings");
  });
});

// Day 1: rice 100 g (360 kcal) + chicken 100 g (120 kcal). Day 2: nothing. Day 3: oil 10 g (88 kcal) + 1 serving of pilaf.
// Pilaf serving = 75 g rice (270 kcal) + 100 g chicken (120 kcal) = 390 kcal.
const log: readonly MealLogEntry[] = [
  entry("l1", "2026-03-01", food("rice", 100), "p1"),
  entry("l2", "2026-03-01", food("chicken", 100), "p2"),
  entry("l3", "2026-03-03", food("oil", 10)),
  entry("l4", "2026-03-03", { kind: "recipe", recipeId: "pilaf", servings: 1 }),
];
const plan: readonly PlanItem[] = [
  planItem("p1", "2026-03-01", food("rice", 100)),
  planItem("p2", "2026-03-01", food("chicken", 100)),
  planItem("p3", "2026-03-01", food("oil", 10)),
];

describe("logDayTotals", () => {
  it("adds the eaten food with the plan's rules: unknown is not zero, coverage says how much", () => {
    const t = value(logDayTotals(log, day("2026-03-01"), foods, recipes));
    expect(t.items).toBe(2);
    expect(t.nutrients.kcal).toEqual({ total: 480, coverage: 1 });
    expect(t.nutrients.protein.total).toBe(30); // 8 + 22
    // Salt: only the rice has it (0.01 g); chicken is unknown. Coverage = 360 / 480 kcal.
    expect(t.nutrients.salt.total).toBeCloseTo(0.01, 10);
    expect(t.nutrients.salt.coverage).toBeCloseTo(0.75, 10);
    expect(t.cost).toBeNull();
  });

  it("declares a partial cost when a food has no price", () => {
    // Day 1: rice 100 g = 20 c, chicken 100 g = 100 c. Day 3: pilaf serving 15 + 100 c, oil unpriced.
    const d1 = value(logDayTotals(log, day("2026-03-01"), foods, recipes, prices));
    expect(d1.cost?.money.minor).toBe(120);
    expect(d1.partialCost).toBe(false);
    const d3 = value(logDayTotals(log, day("2026-03-03"), foods, recipes, prices));
    expect(d3.cost?.money.minor).toBe(115);
    expect(d3.partialCost).toBe(true);
  });

  it("fails on an unknown food instead of dropping it", () => {
    expect(errorOf(logDayTotals([entry("x", "2026-03-01", food("ghost", 10))], day("2026-03-01"), foods, recipes))).toBe("unknown-food");
  });

  it("equals the sum of the energy of its entries, for any quantities", () => {
    fc.assert(fc.property(
      fc.array(fc.tuple(fc.constantFrom("rice", "chicken", "oil"), fc.integer({ min: 1, max: 500 })), { minLength: 1, maxLength: 8 }),
      (rows) => {
        const entries = rows.map(([foodId, grams], i) => entry(`e${i}`, "2026-03-01", food(foodId, grams)));
        const parts = entries.map((e) => value(planItemNutrients(e, foods, recipes)).kcal ?? 0);
        const total = value(logDayTotals(entries, day("2026-03-01"), foods, recipes)).nutrients.kcal.total;
        expect(total).toBeCloseTo(parts.reduce((s, p) => s + p, 0), 6);
      },
    ));
  });
});

describe("intakeSeries", () => {
  it("marks a day without entries as not recorded, never as 0 kcal", () => {
    const s = value(intakeSeries(log, day("2026-03-01"), day("2026-03-03"), foods, recipes));
    expect(s.loggedDays).toBe(2);
    expect(s.days.map((d) => d.logged)).toEqual([true, false, true]);
    expect(s.days[1]?.totals).toBeNull();
    expect(s.days[0]?.totals?.nutrients.kcal.total).toBe(480);
    expect(s.days[2]?.totals?.nutrients.kcal.total).toBe(478); // 88 + 390
  });

  it("declares a day whose meal points to a missing food, and keeps the others readable (SNW-316)", () => {
    const orphan = [...log, entry("l9", "2026-03-02", food("gone", 100))];
    const s = value(intakeSeries(orphan, day("2026-03-01"), day("2026-03-03"), foods, recipes));
    expect(s.loggedDays).toBe(2);
    expect(s.unreadableDays).toBe(1);
    expect(s.days[1]).toMatchObject({ logged: true, totals: null, unreadable: "unknown-food" });
    expect(s.days[0]?.totals?.nutrients.kcal.total).toBe(480);
    expect(s.days[0]?.unreadable).toBeUndefined();
    const missingRecipe = [...log, entry("l8", "2026-03-02", { kind: "recipe", recipeId: "gone", servings: 1 })];
    expect(value(intakeSeries(missingRecipe, day("2026-03-01"), day("2026-03-03"), foods, recipes)).days[1]?.unreadable).toBe("unknown-recipe");
  });

  it("rejects bad ranges and does not mutate frozen input", () => {
    const frozen = deepFreeze([...log]);
    expect(errorOf(intakeSeries(frozen, day("2026-03-03"), day("2026-03-01"), foods, recipes))).toBe("invalid-range");
    expect(errorOf(intakeSeries(frozen, "2026-02-30" as IsoDate, day("2026-03-01"), foods, recipes))).toBe("invalid-day");
    expect(value(intakeSeries(frozen, day("2026-03-01"), day("2026-03-03"), foods, recipes, prices)).loggedDays).toBe(2);
  });
});

describe("adherence", () => {
  it("compares planned and eaten energy and counts plan items eaten via plannedItemId", () => {
    // Plan: 360 + 120 + 88 = 568 kcal. Eaten: 480. Difference -88. Two of three plan items eaten.
    const a = value(adherence(plan, log, day("2026-03-01"), foods, recipes));
    expect(a.plannedKcal?.total).toBe(568);
    expect(a.eatenKcal?.total).toBe(480);
    expect(a.differenceKcal).toBe(-88);
    expect([a.plannedItems, a.eatenPlannedItems]).toEqual([3, 2]);
    expect(a.itemsShare).toBeCloseTo(2 / 3, 10);
  });

  it("never divides by zero: no plan, no log, or neither", () => {
    const noPlan = value(adherence(plan, log, day("2026-03-03"), foods, recipes));
    expect(noPlan).toMatchObject({ plannedKcal: null, differenceKcal: null, plannedItems: 0, itemsShare: null });
    expect(noPlan.eatenKcal?.total).toBe(478);
    const noLog = value(adherence(plan, [], day("2026-03-01"), foods, recipes));
    expect(noLog).toMatchObject({ eatenKcal: null, differenceKcal: null, eatenPlannedItems: 0, itemsShare: 0 });
    const neither = value(adherence([], [], day("2026-03-02"), foods, recipes));
    expect(neither).toMatchObject({ plannedKcal: null, eatenKcal: null, differenceKcal: null, itemsShare: null });
  });

  it("rejects a bad day", () => {
    expect(errorOf(adherence(plan, log, "nope" as IsoDate, foods, recipes))).toBe("invalid-day");
  });
});

describe("dietReport", () => {
  const report = () => value(dietReport(plan, log, day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: 0.8 }));

  it("reports on the readable days when one meal is orphaned (SNW-316)", () => {
    const orphan = [...log, entry("l9", "2026-03-02", food("gone", 100))];
    const r = value(dietReport(plan, orphan, day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: 0.8 }));
    expect(r.loggedDays).toBe(2);
    expect(r.unreadableDays).toBe(1);
    expect(r.averages.kcal.perDay).toBe(479);
  });

  it("averages per LOGGED day, with coverage and reliability", () => {
    const r = report();
    expect(r.loggedDays).toBe(2); // the empty day 2 does not pull the mean down
    expect(r.averages.kcal.perDay).toBe(479); // (480 + 478) / 2
    expect(r.averages.kcal.coverage).toBe(1);
    expect(r.averages.kcal.reliable).toBe(true);
    expect(r.averages.protein.perDay).toBeCloseTo((30 + 22 * 1 + 75 * 0.08 + 0) / 2, 6); // day 3: pilaf 75 g rice -> 6 g, 100 g chicken -> 22 g
    expect(r.days).toHaveLength(3);
  });

  it("validates minimumCoverage", () => {
    expect(errorOf(dietReport(plan, log, day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: 1.5 }))).toBe("invalid-coverage");
    expect(errorOf(dietReport(plan, log, day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: Number.NaN }))).toBe("invalid-coverage");
    expect(value(dietReport(plan, log, day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: 1 })).averages.kcal.reliable).toBe(true);
  });

  it("gives the mean cost per logged day and declares it partial", () => {
    const r = report();
    // (120 + 115) / 2 = 117.5 -> 118 (half up). Oil has no price.
    expect(r.averageCost?.money.minor).toBe(118);
    expect(r.partialCost).toBe(true);
    expect(value(dietReport(plan, log, day("2026-03-01"), day("2026-03-03"), foods, recipes, undefined, { minimumCoverage: 0.5 })).averageCost).toBeNull();
  });

  it("ranks foods by energy share and by frequency, ties by id", () => {
    const r = report();
    // Rice: 360 + 270 = 630; chicken: 120 + 120 = 240; oil: 88. Known total 958.
    expect(r.topByEnergy.map((f) => [f.foodId, f.kcal])).toEqual([["rice", 630], ["chicken", 240], ["oil", 88]]);
    expect(r.topByEnergy[0]?.energyShare).toBeCloseTo(630 / 958, 10);
    // Days: rice 2, chicken 2, oil 1. Tie rice/chicken broken by id.
    expect(r.topByFrequency.map((f) => [f.foodId, f.days])).toEqual([["chicken", 2], ["rice", 2], ["oil", 1]]);
  });

  it("keeps only the top 5", () => {
    const many = Array.from({ length: 7 }, (_, i) => value(createFood({ id: `f${i}`, name: `F${i}`, basis: "g", source: "user", per100: { kcal: 100 + i } })));
    const map: ReadonlyMap<string, Food> = new Map(many.map((f) => [f.id, f]));
    const entries = many.map((f, i) => entry(`e${i}`, "2026-03-01", food(f.id, 100)));
    const r = value(dietReport([], entries, day("2026-03-01"), day("2026-03-01"), map, recipes, undefined, { minimumCoverage: 0.5 }));
    expect(r.topByEnergy.map((f) => f.foodId)).toEqual(["f6", "f5", "f4", "f3", "f2"]);
    expect(r.topByFrequency.map((f) => f.foodId)).toEqual(["f0", "f1", "f2", "f3", "f4"]); // all tie: by id
  });

  it("averages adherence over the logged days that have a plan", () => {
    const r = report();
    expect(r.meanItemsShare).toBeCloseTo(2 / 3, 10); // only day 1 has a plan
    expect(r.meanDifferenceKcal).toBe(-88);
  });

  it("with no logged day has no averages, no cost, no habits", () => {
    const r = value(dietReport(plan, [], day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: 0.5 }));
    expect(r.loggedDays).toBe(0);
    expect(r.averages.kcal).toEqual({ perDay: null, coverage: 0, reliable: false });
    expect(r.averageCost).toBeNull();
    expect(r.topByEnergy).toEqual([]);
    expect(r.meanItemsShare).toBeNull();
  });

  it("does not mutate frozen input", () => {
    const r = value(dietReport(deepFreeze([...plan]), deepFreeze([...log]), day("2026-03-01"), day("2026-03-03"), foods, recipes, prices, { minimumCoverage: 0.8 }));
    expect(r.loggedDays).toBe(2);
  });

  it("lists a food without energy data in habits by frequency only", () => {
    const mystery = value(createFood({ id: "mystery", name: "Mystery", basis: "g", source: "user", per100: {} }));
    const map: ReadonlyMap<string, Food> = new Map([[mystery.id, mystery]]);
    const r = value(dietReport([], [entry("e", "2026-03-01", food("mystery", 50))], day("2026-03-01"), day("2026-03-01"), map, recipes, undefined, { minimumCoverage: 0.5 }));
    expect(r.topByEnergy).toEqual([]);
    expect(r.topByFrequency.map((f) => f.foodId)).toEqual(["mystery"]);
    expect(r.averages.kcal.coverage).toBe(0);
    expect(r.averages.kcal.reliable).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
describe("createGoal", () => {
  const base: Goal = { id: "g", kind: "weight", direction: "decrease", target: 80, unit: "kg", startValue: 85, startDay: day("2026-03-01") };

  it("creates a frozen goal", () => {
    const g = value(createGoal({ ...base, deadline: day("2026-06-01") }));
    expect(g).toMatchObject({ target: 80, deadline: "2026-06-01" });
    expect(Object.isFrozen(g)).toBe(true);
    expect(value(createGoal(base))).not.toHaveProperty("deadline");
    expect(value(createGoal(base))).not.toHaveProperty("subject");
    expect(value(createGoal({ ...base, subject: " Pull-up " })).subject).toBe("Pull-up");
  });

  it("rejects hostile or contradictory input", () => {
    expect(errorOf(createGoal({ ...base, startValue: 80 }))).toBe("start-equals-target");
    expect(errorOf(createGoal({ ...base, startValue: 70 }))).toBe("wrong-direction");
    expect(errorOf(createGoal({ ...base, direction: "increase" }))).toBe("wrong-direction");
    expect(errorOf(createGoal({ ...base, target: Number.NaN }))).toBe("invalid-target");
    expect(errorOf(createGoal({ ...base, startValue: Number.POSITIVE_INFINITY }))).toBe("invalid-start");
    expect(errorOf(createGoal({ ...base, kind: "mood" as "weight" }))).toBe("invalid-kind");
    expect(errorOf(createGoal({ ...base, direction: "sideways" as "decrease" }))).toBe("invalid-direction");
    expect(errorOf(createGoal({ ...base, unit: " " }))).toBe("invalid-unit");
    expect(errorOf(createGoal({ ...base, id: "" }))).toBe("invalid-id");
    expect(errorOf(createGoal({ ...base, subject: "  " }))).toBe("invalid-subject");
    expect(errorOf(createGoal({ ...base, startDay: "2026-02-30" as IsoDate }))).toBe("invalid-day");
    expect(errorOf(createGoal({ ...base, deadline: day("2026-02-01") }))).toBe("invalid-deadline");
    expect(errorOf(createGoal({ ...base, achievedOn: "2026-02-31" as IsoDate }))).toBe("invalid-achieved-on");
    expect(errorOf(createGoal({ ...base, achievedOn: day("2026-02-01") }))).toBe("invalid-achieved-on");
  });
});

describe("goalProgress", () => {
  const decrease = value(createGoal({ id: "g", kind: "weight", direction: "decrease", target: 80, unit: "kg", startValue: 85, startDay: day("2026-03-01"), deadline: day("2026-03-31") }));
  const increase = value(createGoal({ id: "h", kind: "load", direction: "increase", target: 100, unit: "kg", startValue: 60, startDay: day("2026-03-01") }));
  const values = (rows: readonly (readonly [string, number])[]): ReadonlyMap<IsoDate, number> => new Map(rows.map(([d, v]) => [day(d), v]));

  it("measures the fraction on the latest value (decrease): (85 - 82.5) / (85 - 80) = 0.5", () => {
    const p = goalProgress(decrease, values([["2026-03-02", 84], ["2026-03-05", 82.5]]), day("2026-03-10"));
    expect(p).toEqual({ current: 82.5, fraction: 0.5, achieved: false, achievedOn: null, touchedOn: null, remaining: 2.5, daysLeft: 21, expired: false });
  });

  it("measures the fraction (increase): (70 - 60) / (100 - 60) = 0.25", () => {
    const p = goalProgress(increase, values([["2026-03-04", 70]]), day("2026-03-10"));
    expect(p.fraction).toBe(0.25);
    expect(p.daysLeft).toBeNull();
  });

  it("clamps a value moving the wrong way to 0, with no value at all to 0 and current null", () => {
    expect(goalProgress(decrease, values([["2026-03-02", 90]]), day("2026-03-10")).fraction).toBe(0);
    expect(goalProgress(decrease, values([]), day("2026-03-10"))).toMatchObject({ current: null, remaining: null, fraction: 0, achieved: false });
  });

  it("is reached only while the latest value meets the target, dated by the first measurement that did", () => {
    const rows = [["2026-03-02", 83], ["2026-03-06", 79.5], ["2026-03-08", 79]] as const;
    expect(goalProgress(decrease, values(rows), day("2026-03-15"))).toMatchObject({ current: 79, fraction: 1, achieved: true, achievedOn: "2026-03-06", remaining: 0 });
    // The target is reached on exact equality as well, whatever the order the days are listed in.
    expect(goalProgress(increase, values([["2026-03-03", 100]]), day("2026-03-03")).achievedOn).toBe("2026-03-03");
    expect(goalProgress(decrease, values([...rows].reverse()), day("2026-03-15"))).toMatchObject({ current: 79, achievedOn: "2026-03-06" });
  });

  it("body fat 21.7 -> 15 %, one low reading on 25 Oct, 20.5 % now, deadline passed: not reached, 5.5 points to go (SNW-7600)", () => {
    const fat = value(createGoal({ id: "f", kind: "body-fat", direction: "decrease", target: 15, unit: "%", startValue: 21.7, startDay: day("2026-10-22"), deadline: day("2026-12-20") }));
    const p = goalProgress(fat, values([["2026-10-22", 21.7], ["2026-10-25", 14.8], ["2026-10-26", 21.4], ["2026-12-24", 20.5]]), day("2026-12-26"));
    expect(p).toMatchObject({ current: 20.5, achieved: false, achievedOn: null, touchedOn: "2026-10-25", expired: true, daysLeft: 0 });
    expect(p.remaining).toBeCloseTo(5.5, 10);
    expect(p.fraction).toBeCloseTo(1.2 / 6.7, 10);
    // The same with a «reached» date stored by an import, which the measurements contradict: no measurement backs it, so it is not even «touched».
    const stored = value(createGoal({ ...fat, achievedOn: day("2026-10-25") }));
    expect(goalProgress(stored, values([["2026-10-22", 21.7], ["2026-12-24", 20.5]]), day("2026-12-26"))).toMatchObject({ achieved: false, achievedOn: null, touchedOn: null });
  });

  it("an increase goal reached and then lost is open again", () => {
    const p = goalProgress(increase, values([["2026-03-03", 101], ["2026-03-09", 90]]), day("2026-03-10"));
    expect(p).toMatchObject({ current: 90, fraction: 0.75, remaining: 10, achieved: false, achievedOn: null, touchedOn: "2026-03-03", expired: false });
  });

  it("past the target counts as reached, with nothing left", () => {
    expect(goalProgress(increase, values([["2026-03-03", 130]]), day("2026-03-10"))).toMatchObject({ fraction: 1, remaining: 0, achieved: true });
    expect(goalProgress(decrease, values([["2026-03-03", 70]]), day("2026-03-10"))).toMatchObject({ fraction: 1, remaining: 0, achieved: true });
  });

  it("a single measurement, the starting one, is 0 % with the whole way to go", () => {
    expect(goalProgress(decrease, values([["2026-03-01", 85]]), day("2026-03-01"))).toMatchObject({ current: 85, remaining: 5, achieved: false, touchedOn: null });
  });

  it("a stored achievedOn counts only where there is no measurement to check it against; a measured date comes first", () => {
    const stored = value(createGoal({ ...decrease, achievedOn: day("2026-03-04") }));
    expect(goalProgress(stored, values([]), day("2026-03-10"))).toMatchObject({ achievedOn: "2026-03-04", achieved: true, fraction: 1 });
    expect(goalProgress(stored, values([["2026-03-06", 79.5]]), day("2026-03-10")).achievedOn).toBe("2026-03-06");
    expect(goalProgress(stored, values([["2026-03-06", 79.5], ["2026-03-07", 84]]), day("2026-03-10"))).toMatchObject({ achieved: false, achievedOn: null });
    // A date still to come has not happened.
    expect(goalProgress(stored, values([]), day("2026-03-02"))).toMatchObject({ achieved: false, achievedOn: null });
  });

  it("ignores values before the start day, after today and non-finite ones", () => {
    const p = goalProgress(decrease, values([["2026-02-20", 70], ["2026-03-03", 83], ["2026-03-20", 70], ["2026-03-04", Number.NaN]]), day("2026-03-10"));
    expect(p).toMatchObject({ current: 83, achievedOn: null });
  });

  it("counts days left down to 0; the deadline day itself is not expired yet", () => {
    expect(goalProgress(decrease, values([]), day("2026-03-31"))).toMatchObject({ daysLeft: 0, expired: false });
    expect(goalProgress(decrease, values([]), day("2026-04-01"))).toMatchObject({ daysLeft: 0, expired: true });
    expect(goalProgress(increase, values([]), day("2026-04-01"))).toMatchObject({ daysLeft: null, expired: false });
  });

  it("has a fraction in [0, 1] that is 1 exactly when the latest value meets the target (properties)", () => {
    const goalArb = fc.record({
      direction: fc.constantFrom("decrease" as const, "increase" as const),
      start: fc.integer({ min: 200, max: 400 }),
      gap: fc.integer({ min: 1, max: 100 }),
    });
    const rowsArb = fc.array(fc.tuple(fc.integer({ min: 0, max: 30 }), fc.integer({ min: 0, max: 600 })), { maxLength: 20 });
    fc.assert(fc.property(goalArb, rowsArb, (g, rows) => {
      const sign = g.direction === "decrease" ? -1 : 1;
      const goal = value(createGoal({ id: "g", kind: "custom", direction: g.direction, target: g.start + sign * g.gap, unit: "u", startValue: g.start, startDay: day("2026-03-01") }));
      const toMap = (list: readonly (readonly [number, number])[]): ReadonlyMap<IsoDate, number> =>
        new Map(list.map(([offset, v]) => [addDays(day("2026-03-01"), offset), v / 2] as const));
      const today = day("2026-04-30");
      const first = goalProgress(goal, toMap(rows), today);
      expect(first.fraction).toBeGreaterThanOrEqual(0);
      expect(first.fraction).toBeLessThanOrEqual(1);
      const met = first.current !== null && sign * (first.current - goal.target) >= 0;
      expect(first.achieved).toBe(met);
      expect(first.achievedOn !== null).toBe(met);
      expect(first.fraction === 1).toBe(met);
      expect(first.remaining === 0).toBe(met);
    }));
  });
});

describe("fulfilledByLog and consumptionFromLog", () => {
  it("maps the plan items that have a log entry to that entry", () => {
    const log = [entry("l1", "2026-10-26", food("rice", 100), "p1"), entry("l2", "2026-10-26", food("oil", 10))];
    expect([...fulfilledByLog(log)]).toEqual([["p1", "l1"]]);
  });

  it("eating a recipe is one consumption per ingredient, scaled by the servings eaten, with the ids the caller derives", () => {
    const e = entry("l3", "2026-10-27", { kind: "recipe", recipeId: "pilaf", servings: 1 });
    const moves = value(consumptionFromLog(e, recipes, (foodId) => `c:${e.id}:${foodId}`));
    expect(moves).toEqual([
      { id: "c:l3:rice", foodId: "rice", day: "2026-10-27", kind: "consumption", quantity: qty(75) },
      { id: "c:l3:chicken", foodId: "chicken", day: "2026-10-27", kind: "consumption", quantity: qty(100) },
    ]);
    expect(value(consumptionFromLog(e, recipes, (foodId) => `c:${e.id}:${foodId}`))).toEqual(moves); // same meal, same movements
  });

  it("a plain food is one movement; an unknown recipe is an error, never a silent drop", () => {
    const plain = value(consumptionFromLog(entry("l4", "2026-10-27", food("oil", 15)), recipes, (f) => `c:${f}`));
    expect(plain).toEqual([{ id: "c:oil", foodId: "oil", day: "2026-10-27", kind: "consumption", quantity: qty(15) }]);
    expect(consumptionFromLog(entry("l5", "2026-10-27", { kind: "recipe", recipeId: "ghost", servings: 1 }), recipes, (f) => f)).toEqual({ ok: false, error: "unknown-recipe" });
  });
});

describe("free energy eaten off the plan", () => {
  const free = (id: string, d: string, input: Parameters<typeof createFreeIntake>[0]): MealLogEntry =>
    value(createMealLogEntry({ id, day: day(d), slot: "snack", free: input }));

  it("an entry is exactly a food or recipe, or free energy", () => {
    expect(errorOf(createMealLogEntry({ id: "x", day: day("2026-10-27"), slot: "snack" }))).toBe("invalid-ref");
    expect(errorOf(createMealLogEntry({ id: "x", day: day("2026-10-27"), slot: "snack", ref: food("rice", 10), free: { kcal: 100, source: "declared" } }))).toBe("invalid-ref");
    // Free energy may fulfil a planned treat, but the link must not be blank.
    expect(errorOf(createMealLogEntry({ id: "x", day: day("2026-10-27"), slot: "snack", free: { kcal: 100, source: "declared" }, plannedItemId: " " }))).toBe("invalid-planned-item");
    expect(value(createMealLogEntry({ id: "x", day: day("2026-10-27"), slot: "snack", free: { kcal: 100, source: "declared" }, plannedItemId: "p1" })).plannedItemId).toBe("p1");
  });

  it("kcal must be known and positive; a macro is known or null, never silently 0", () => {
    for (const kcal of [0, -5, Number.NaN, Infinity, 20_001]) expect(errorOf(createFreeIntake({ kcal, source: "declared" }))).toBe("invalid-free-intake");
    expect(errorOf(createFreeIntake({ kcal: 300, protein: -1, source: "declared" }))).toBe("invalid-free-intake");
    expect(errorOf(createFreeIntake({ kcal: 300, source: "guess" as never }))).toBe("invalid-free-intake");
    const made = value(createFreeIntake({ kcal: 300, fat: 12, source: "estimated", label: "  pizza " }));
    expect(made).toEqual({ kcal: 300, protein: null, carbs: null, fat: 12, source: "estimated", label: "pizza" });
  });

  it("counts in the day's energy; the macros it does not give stay unknown (coverage drops), they do not become 0", () => {
    const entries = [entry("l1", "2026-10-27", food("rice", 100)), free("f1", "2026-10-27", { kcal: 640, source: "estimated" })];
    const totals = value(logDayTotals(entries, day("2026-10-27"), foods, recipes));
    expect(totals.nutrients.kcal.total).toBeCloseTo(360 + 640, 6);
    expect(totals.nutrients.kcal.coverage).toBe(1);
    expect(totals.nutrients.protein.total).toBe(8); // only the known part
    expect(totals.nutrients.protein.coverage).toBeLessThan(1);
    expect(totals.items).toBe(2);
  });

  it("a day with only free energy is a logged day with a known kcal total", () => {
    const series = value(intakeSeries([free("f1", "2026-10-27", { kcal: 500, protein: 20, carbs: 60, fat: 20, source: "declared" })], day("2026-10-26"), day("2026-10-28"), foods, recipes));
    expect(series.loggedDays).toBe(1);
    expect(series.days.map((d) => d.totals?.nutrients.kcal.total ?? null)).toEqual([null, 500, null]);
  });

  it("takes nothing out of the pantry and gives no habit suggestions", () => {
    const f = free("f1", "2026-10-27", { kcal: 500, source: "declared" });
    expect(value(consumptionFromLog(f, recipes, (id) => id))).toEqual([]);
    expect(value(habitFrequencies([f], { from: day("2026-10-01"), to: day("2026-10-31") }))).toEqual([]);
  });

  it("the diet report averages energy with free energy and still lists food shares only for foods", () => {
    const log = [entry("l1", "2026-10-27", food("rice", 100)), free("f1", "2026-10-27", { kcal: 640, source: "estimated" })];
    const report = value(dietReport([], log, day("2026-10-27"), day("2026-10-27"), foods, recipes, undefined, { minimumCoverage: 0.5 }));
    expect(report.averages.kcal.perDay).toBeCloseTo(1000, 6);
    expect(report.topByEnergy.map((s) => s.foodId)).toEqual(["rice"]);
  });
});
