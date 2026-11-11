import { describe, expect, it } from "vitest";
import { autoPlan, AUTOPLAN_DEFAULTS, type AutoPlanCandidate, type AutoPlanInput } from "./autoplan";
import type { FoodRole } from "./food";
import { addDays, mondayOf, type IsoDate } from "./calendar";
import { adherence, dietReport, fulfilledByLog, intakeSeries, isFoodEntry, movingAverage, weightSeries } from "./checkin";
import { stockLevel, type StockMovement } from "./ledger";
import { habitFrequencies, habitsForSlot } from "./habits";
import { dayTotals, toPlannedConsumption, weekTotals, type PlanItem } from "./mealplan";
import { projectFood, shoppingNeeds, type PlannedConsumption } from "./projection";
import { buildShoppingList } from "./shopping";
import { observedPrices, spendBy } from "./spending";
import { scaleWorld, type ScaleWorld } from "./test-support/scale-world";
import { timed } from "./test-support/timing";
import type { Result } from "./result";

/**
 * Scale tests: five years of synthetic use (see `scaleWorld`). Each screen-level function must stay far from what a
 * render can afford. Two kinds of limit, both wide so a slow CI machine does not make them flaky:
 *  - counts of reads on the big inputs (deterministic: they catch an algorithm that grows with foods x movements);
 *  - milliseconds, about ten times what a laptop measures, which catch the rest.
 */

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${JSON.stringify(r.error)}`);
  return r.value;
}

const world: ScaleWorld = scaleWorld();
const WEEK_FROM = addDays(world.today, -6);
const WEEK_TO = world.today;
const planned: readonly PlannedConsumption[] = value(toPlannedConsumption(world.plan, world.recipes, fulfilledByLog(world.log)));

/** An array that counts how many elements are read from it, whichever way (index, iteration, array methods). */
function counting<T>(items: readonly T[]): { view: readonly T[]; reads: () => number } {
  let reads = 0;
  const view = new Proxy(items as T[], {
    get(target, key, receiver) {
      if (typeof key === "string" && key !== "length" && key.length > 0 && key.charCodeAt(0) >= 48 && key.charCodeAt(0) <= 57) reads += 1;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  return { view, reads: () => reads };
}

describe("the synthetic world", () => {
  it("is as large as five years of use and the same every time", () => {
    expect(world.plan).toHaveLength(9000);
    expect(world.movements).toHaveLength(15_000);
    expect(world.log).toHaveLength(5000);
    expect(world.foods.size).toBe(2000);
    expect(world.recipes.size).toBe(400);
    expect(world.weighIns).toHaveLength(1800);
    const again = scaleWorld();
    expect(again.movements.slice(0, 50)).toEqual(world.movements.slice(0, 50));
    expect(again.plan.at(-1)).toEqual(world.plan.at(-1));
    expect(scaleWorld({ seed: 7, days: 30, foods: 20, recipes: 4, movements: 100, logEntries: 50, weighIns: 30 }).movements).not.toEqual(again.movements.slice(0, 100));
  });
});

describe("stock and shopping at scale", () => {
  it("shoppingNeeds reads every movement a small number of times, not once per food", () => {
    const { view, reads } = counting(world.movements);
    const needs = value(shoppingNeeds(world.specs, view, planned, WEEK_FROM, WEEK_TO));
    expect(needs.length).toBeGreaterThan(10);
    // 2 000 foods against 15 000 movements: reading the ledger once per food would be 30 million reads.
    expect(reads()).toBeLessThan(world.movements.length * 12);
  });

  it("shoppingNeeds for a week with 2 000 foods and 15 000 movements is far from a frame budget", () => {
    const run = timed(() => value(shoppingNeeds(world.specs, world.movements, planned, WEEK_FROM, WEEK_TO)));
    expect(run.ms).toBeLessThan(800);
  });

  it("shoppingNeeds gives, food by food, what projectFood gives (second road)", () => {
    const subset = world.specs.filter((_, i) => i % 13 === 0);
    const needs = value(shoppingNeeds(subset, world.movements, planned, WEEK_FROM, WEEK_TO));
    const expected = [...subset]
      .sort((a, b) => (a.foodId < b.foodId ? -1 : 1))
      .map((spec) => value(projectFood(spec, world.movements, planned, WEEK_FROM, WEEK_TO)))
      .filter((p) => p.days.length > 0);
    expect(needs).toEqual(expected);
  });

  it("a long window does not cost more than the days that have something planned", () => {
    const run = timed(() => value(shoppingNeeds(world.specs, world.movements, planned, world.start, world.today)));
    expect(run.value.length).toBeGreaterThan(500);
    expect(run.ms).toBeLessThan(1500);
  });

  it("buildShoppingList over the projections is instant", () => {
    const needs = value(shoppingNeeds(world.specs, world.movements, planned, world.start, world.today));
    const run = timed(() => value(buildShoppingList(needs, world.foods, world.prices)));
    expect(run.value.rows.length + run.value.coveredByHome.length).toBe(needs.length);
    expect(run.ms).toBeLessThan(500);
  });

  it("one stockLevel on 15 000 movements takes milliseconds", () => {
    const first = world.specs[0];
    if (first === undefined) throw new Error("no spec");
    const run = timed(() => value(stockLevel(world.movements, first, world.today)));
    expect(run.value.available.amount).toBeGreaterThanOrEqual(0);
    expect(run.ms).toBeLessThan(400);
  });
});

describe("day, week and diet totals at scale", () => {
  it("dayTotals and weekTotals over 9 000 plan entries", () => {
    const day = timed(() => value(dayTotals(world.plan, world.today, world.foods, world.recipes, world.prices)));
    expect(day.value.items).toBe(5);
    expect(day.ms).toBeLessThan(200);
    const week = timed(() => value(weekTotals(world.plan, mondayOf(WEEK_FROM), world.foods, world.recipes, world.prices)));
    expect(week.value.days).toHaveLength(7);
    expect(week.ms).toBeLessThan(300);
  });

  it("intakeSeries over five years of log is linear in the log", () => {
    const run = timed(() => value(intakeSeries(world.log, world.start, world.today, world.foods, world.recipes, world.prices)));
    expect(run.value.loggedDays).toBeGreaterThan(1000);
    expect(run.ms).toBeLessThan(800);
  });

  it("dietReport over five years of plan and log", () => {
    const run = timed(() => value(dietReport(world.plan, world.log, world.start, world.today, world.foods, world.recipes, world.prices, { minimumCoverage: 0.8 })));
    expect(run.value.loggedDays).toBeGreaterThan(1000);
    expect(run.value.topByEnergy).toHaveLength(5);
    expect(run.ms).toBeLessThan(3000);
  });

  it("dietReport reads the plan and the log a small number of times, not once per day", () => {
    const plan = counting<PlanItem>(world.plan);
    const log = counting(world.log);
    const report = value(dietReport(plan.view, log.view, world.start, world.today, world.foods, world.recipes, world.prices, { minimumCoverage: 0.8 }));
    expect(report.loggedDays).toBeGreaterThan(1000);
    // 1 800 days against 9 000 + 5 000 entries: one pass per day would be 25 million reads.
    expect(plan.reads()).toBeLessThan(world.plan.length * 8);
    expect(log.reads()).toBeLessThan(world.log.length * 12);
  });

  it("the report equals the day-by-day public functions (second road)", () => {
    const from = addDays(world.today, -119);
    const report = value(dietReport(world.plan, world.log, from, world.today, world.foods, world.recipes, world.prices, { minimumCoverage: 0.8 }));
    const shares: number[] = [];
    const differences: number[] = [];
    for (const d of report.days) {
      if (d.totals === null) continue;
      expect(d.totals).toEqual(value(dayTotals(world.log.filter(isFoodEntry).filter((e) => e.day === d.day), d.day, world.foods, world.recipes, world.prices)));
      const a = value(adherence(world.plan, world.log, d.day, world.foods, world.recipes));
      if (a.itemsShare !== null) shares.push(a.itemsShare);
      if (a.differenceKcal !== null) differences.push(a.differenceKcal);
    }
    expect(report.meanItemsShare).toBe(shares.reduce((a, x) => a + x, 0) / shares.length);
    expect(report.meanDifferenceKcal).toBe(differences.reduce((a, x) => a + x, 0) / differences.length);
  });

  it("weight series and moving averages over 1 800 weigh-ins", () => {
    const series = timed(() => value(weightSeries(world.weighIns, world.start, world.today)));
    expect(series.value).toHaveLength(1800);
    expect(series.ms).toBeLessThan(200);
    const seven = timed(() => value(movingAverage(series.value, 7)));
    const year = timed(() => value(movingAverage(series.value, 365)));
    expect(seven.value).toHaveLength(1800);
    expect(year.value).toHaveLength(1800);
    expect(seven.ms).toBeLessThan(200);
    expect(year.ms).toBeLessThan(500);
  });
});

describe("habits and spending at scale", () => {
  it("habitFrequencies and habitsForSlot over five years of log", () => {
    const window = { from: world.start, to: world.today };
    const all = timed(() => value(habitFrequencies(world.log, window)));
    expect(all.value.length).toBeGreaterThan(100);
    expect(all.ms).toBeLessThan(300);
    const slot = timed(() => value(habitsForSlot(world.log, "lunch", window, 5)));
    expect(slot.value).toHaveLength(5);
    expect(slot.ms).toBeLessThan(300);
  });

  it("spendBy for every grouping and observedPrices over 15 000 movements", () => {
    const period = { from: world.start, to: world.today };
    for (const groupBy of ["day", "week", "month", "food", "aisle"] as const) {
      const run = timed(() => value(spendBy(world.movements, world.foods, period, groupBy)));
      expect(run.value.total).not.toBeNull();
      expect(run.ms).toBeLessThan(400);
    }
    const prices = timed(() => value(observedPrices(world.movements, world.foods)));
    expect(prices.value.length).toBeGreaterThan(100);
    expect(prices.ms).toBeLessThan(400);
  });
});

describe("auto-plan at scale", () => {
  const ROLES: readonly FoodRole[] = ["P", "C", "V", "F", "R", "D"];
  const candidates: readonly AutoPlanCandidate[] = [
    ...[...world.foods.keys()].slice(0, 300).map((foodId, i): AutoPlanCandidate => ({ kind: "food", foodId, roles: [ROLES[i % ROLES.length] ?? "P"], unit: "g", min: 40, max: 300 })),
    ...[...world.recipes.keys()].slice(0, 20).map((recipeId): AutoPlanCandidate => ({ kind: "recipe", recipeId, roles: ["P", "C", "V"], min: 0.5, max: 2.5 })),
  ];

  function weekInput(): AutoPlanInput {
    const monday = addDays(mondayOf(world.today), 7);
    const days: IsoDate[] = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
    return {
      days,
      slots: [
        { slot: "breakfast", share: 25, parts: [{ roles: ["C"] }, { roles: ["D", "P"] }, { roles: ["R"], chance: 0.6 }] },
        { slot: "lunch", share: 40, parts: [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }, { roles: ["F"], chance: 0.75 }] },
        { slot: "dinner", share: 35, parts: [{ roles: ["P"] }, { roles: ["C"] }, { roles: ["V"] }, { roles: ["F"], chance: 0.75 }] },
      ],
      targets: { kcal: { min: 2300, max: 2500 } },
      targetOptions: { tolerance: 0.05, minimumCoverage: 0.5 },
      foods: world.foods,
      recipes: world.recipes,
      candidates,
      existing: world.plan,
      mode: "fill",
      source: "targets",
      newIds: Array.from({ length: 200 }, (_, i) => `auto-${i}`),
      seed: 42,
      rounding: { step: 5, servingsStep: 0.25 },
      variety: { maxPerDay: 1, maxPerDayByRole: { F: 3 }, maxConsecutiveDays: 2 },
      habits: { log: world.log, window: { from: world.start, to: world.today } },
      pantry: { today: world.today, specs: world.specs, movements: world.movements },
      solver: { ...AUTOPLAN_DEFAULTS.solver },
    };
  }

  it("plans one week on top of five years of plan, log and stock", () => {
    const run = timed(() => value(autoPlan(weekInput())));
    expect(run.value.items.length).toBeGreaterThan(world.plan.length);
    expect(run.ms).toBeLessThan(4000);
  });

  it("is deterministic at scale", () => {
    expect(value(autoPlan(weekInput())).items).toEqual(value(autoPlan(weekInput())).items);
  });
});

describe("the movements helper", () => {
  it("counts reads through indexes and iteration", () => {
    const sample: readonly StockMovement[] = world.movements.slice(0, 10);
    const c = counting(sample);
    for (const m of c.view) void m;
    c.view.map((m) => m.id);
    expect(c.reads()).toBe(20);
  });
});
