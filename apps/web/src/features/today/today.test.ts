import { createMealLogEntry, type Activity, type DailySteps, type PlannedWorkout, type WeighIn } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { buildDay, type Data } from "../mealplan/mealplan";
import { computeKitchen } from "../pantry/kitchen";
import { day, FOODS, ID, MON, must, PANTRY, PLAN, PRICES, RECIPE, TUE, uuid } from "../../test-support/kitchen";
import { icuToday, laterMeals, nextMeal, shoppingProblems, shoppingSummary, weightSummary, workoutSeconds, workoutsToday, slotAt } from "./today";

/*
  Every expected number is worked out by hand from the synthetic week of test-support/kitchen.ts (Monday 2 Nov 2026 is «today»).
  Each food has 100 kcal per 100 g:
    Monday breakfast  2 eggs of 60 g = 120 g              -> 120 kcal
    Monday lunch      the whole recipe 160 g + 200 g      -> 360 kcal
*/

const foods = new Map(FOODS.map((f) => [f.id, f]));
const data = (log: Data["log"] = []): Data => ({ foods, recipes: new Map([[RECIPE.id, RECIPE]]), plan: PLAN, log, prices: new Map() });
const ate = (n: number, itemId: string) => {
  const item = PLAN.find((p) => p.id === itemId);
  if (item === undefined) throw new Error("no such item");
  return must(createMealLogEntry({ id: uuid(n), day: item.day, slot: item.slot, ref: item.ref, plannedItemId: item.id }));
};

describe("nextMeal", () => {
  it("is the first meal with something left to eat, with its energy", () => {
    const next = nextMeal(buildDay(MON, data(), {}));
    expect(next?.slot).toBe("breakfast");
    expect(next?.lines.map((l) => l.item.id)).toEqual([ID.monBreakfast]);
    expect(next?.kcal).toEqual({ amount: 120, partial: false });
  });

  it("moves on to lunch when breakfast is marked, and to nothing when the whole plan is", () => {
    const afterBreakfast = nextMeal(buildDay(MON, data([ate(1, ID.monBreakfast)]), {}));
    expect(afterBreakfast?.slot).toBe("lunch");
    expect(afterBreakfast?.kcal).toEqual({ amount: 360, partial: false });
    expect(nextMeal(buildDay(MON, data([ate(1, ID.monBreakfast), ate(2, ID.monLunch)]), {}))).toBeNull();
  });

  it("is nothing on a day without a plan, and never offers a line it cannot calculate", () => {
    expect(nextMeal(buildDay(day("2026-11-10"), data(), {}))).toBeNull();
    // The recipe is gone: the lunch cannot be calculated, so it is not offered; breakfast still is.
    const noRecipe: Data = { ...data(), recipes: new Map() };
    expect(nextMeal(buildDay(MON, noRecipe, {}))?.slot).toBe("breakfast");
    expect(nextMeal(buildDay(MON, { ...noRecipe, log: [ate(1, ID.monBreakfast)] }, {}))).toBeNull();
  });
});

describe("laterMeals", () => {
  it("lists the meals after the next one, with what is left of each", () => {
    expect(laterMeals(buildDay(MON, data(), {})).map((m) => [m.slot, m.kcal])).toEqual([["lunch", { amount: 360, partial: false }]]);
  });

  it("is empty when the next meal is the last one, when all is eaten and on a day without a plan", () => {
    expect(laterMeals(buildDay(MON, data([ate(1, ID.monBreakfast)]), {}))).toEqual([]);
    expect(laterMeals(buildDay(MON, data([ate(1, ID.monBreakfast), ate(2, ID.monLunch)]), {}))).toEqual([]);
    expect(laterMeals(buildDay(day("2026-11-10"), data(), {}))).toEqual([]);
  });
});

describe("workouts", () => {
  const w = (id: string, dayOf: string, extra: Partial<PlannedWorkout> = {}): PlannedWorkout => ({ id, day: day(dayOf), title: id, sport: "running", script: "10m Z1", source: "local", sync: "local-only", ...extra });

  it("lists only today's, timed ones first", () => {
    const plan = [w("b", "2026-11-02", { startTime: "18:00" }), w("x", "2026-11-03"), w("a", "2026-11-02", { startTime: "07:30" })];
    expect(workoutsToday(plan, MON).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("takes the declared duration, else the script's when every piece has a time, else nothing", () => {
    expect(workoutSeconds(w("a", "2026-11-02", { durationSeconds: 1800 }))).toBe(1800);
    // 10 minutes at Z1 = 600 s.
    expect(workoutSeconds(w("b", "2026-11-02"))).toBe(600);
    // Reps without a time per rep: unknown, never 0.
    expect(workoutSeconds(w("c", "2026-11-02", { script: "3x8 Pull-up" }))).toBeNull();
    expect(workoutSeconds(w("d", "2026-11-02", { script: "  " }))).toBeNull();
  });
});

describe("weightSummary", () => {
  const kg = (n: number, dayOf: string, weightKg: number): WeighIn => ({ id: uuid(n), day: day(dayOf), weightKg, source: "manual" });

  it("says «not yet today» and averages the days that have a weight (80 and 81 -> 80,5)", () => {
    const summary = weightSummary([kg(1, "2026-10-30", 81), kg(2, "2026-11-01", 80)], MON);
    expect(summary.latest).toEqual({ day: "2026-11-01", weightKg: 80 });
    expect(summary.recordedToday).toBe(false);
    expect(summary.average).toBeCloseTo(80.5, 10);
    expect(summary.samples).toBe(2);
    expect(summary.weeklyChangeKg).toBeNull();
  });

  it("recognises today, and the mean of three days (81, 80, 79 -> 80)", () => {
    const summary = weightSummary([kg(1, "2026-10-30", 81), kg(2, "2026-11-01", 80), kg(3, "2026-11-02", 79)], MON);
    expect(summary.latest).toEqual({ day: "2026-11-02", weightKg: 79 });
    expect(summary.recordedToday).toBe(true);
    expect(summary.average).toBeCloseTo(80, 10);
    expect(summary.samples).toBe(3);
  });

  it("gives the change of a week when both weeks have three weigh-ins (81 -> 80 is -1)", () => {
    const rows = [kg(1, "2026-10-20", 81), kg(2, "2026-10-22", 81), kg(3, "2026-10-24", 81), kg(4, "2026-10-28", 80), kg(5, "2026-10-30", 80), kg(6, "2026-11-01", 80)];
    expect(weightSummary(rows, MON).weeklyChangeKg).toBeCloseTo(-1, 10);
  });

  it("counts the days since the latest weigh-in and says where it came from (a stale one is the card's reason to ask)", () => {
    const week = weightSummary([kg(1, "2026-11-01", 80)], MON);
    expect(week.daysAgo).toBe(1);
    expect(week.source).toBe("manual");
    expect(weightSummary([kg(1, "2026-11-02", 80)], MON).daysAgo).toBe(0);
    // Saturday 12 September is 51 days before Monday 2 November
    expect(weightSummary([kg(1, "2026-09-12", 80)], MON).daysAgo).toBe(51);
    const scale: WeighIn = { id: uuid(2), day: day("2026-11-01"), weightKg: 80, source: "scale" };
    expect(weightSummary([scale], MON).source).toBe("scale");
  });

  it("draws a trend of 30 days only with three weigh-ins in them: the 7-day mean for the line, the raw readings for the dots", () => {
    expect(weightSummary([kg(1, "2026-10-30", 81), kg(2, "2026-11-01", 80)], MON).chart).toBeNull();
    // three readings, but the oldest is out of the 30 days: still no chart
    expect(weightSummary([kg(1, "2026-09-20", 82), kg(2, "2026-10-30", 81), kg(3, "2026-11-01", 80)], MON).chart).toBeNull();
    const chart = weightSummary([kg(1, "2026-10-20", 82), kg(2, "2026-10-30", 81), kg(3, "2026-11-01", 80)], MON).chart;
    // from the first reading (Tuesday 20 October) to today
    expect(chart?.points).toHaveLength(14);
    expect(chart?.points[0]?.day).toBe("2026-10-20");
    expect(chart?.points.at(-1)).toMatchObject({ day: "2026-11-02", raw: null });
    expect(chart?.points.find((p) => p.day === "2026-11-01")).toMatchObject({ raw: 80, average: (81 + 80) / 2 });
    expect(chart?.points.find((p) => p.day === "2026-10-20")).toMatchObject({ raw: 82, average: 82 });
    expect(chart?.points[0]).toMatchObject({ raw: 82, average: 82 });
  });

  it("is empty without weigh-ins, and ignores one older than the look-back or in the future", () => {
    const none = { latest: null, recordedToday: false, daysAgo: null, source: null, average: null, samples: 0, weeklyChangeKg: null, chart: null };
    expect(weightSummary([], MON)).toEqual(none);
    expect(weightSummary([kg(1, "2026-06-01", 80), kg(2, "2026-11-09", 70)], MON)).toEqual(none);
  });

  it("has a latest weight but no average when the last weigh-in is older than 7 days", () => {
    const summary = weightSummary([kg(1, "2026-10-20", 82)], MON);
    expect(summary.latest).toEqual({ day: "2026-10-20", weightKg: 82 });
    expect(summary.average).toBeNull();
  });

  it("does not call one weigh-in an average (it would only repeat the latest weight)", () => {
    const summary = weightSummary([kg(1, "2026-11-02", 79.5)], MON);
    expect(summary.latest).toEqual({ day: "2026-11-02", weightKg: 79.5 });
    expect(summary.samples).toBe(1);
    expect(summary.average).toBeNull();
  });
});

describe("shoppingSummary", () => {
  const base = { foods: FOODS, movements: PANTRY, plan: PLAN, recipes: [RECIPE], wishes: [], log: [], prices: PRICES, extras: [], unreadable: [] };

  it("counts what the plan is missing (pasta, sauce, eggs; the milk is covered) and totals it: 1,20 + 1,50 + 1,80 = 4,50", () => {
    const summary = shoppingSummary(computeKitchen(base, MON, 7));
    expect(summary.items).toBe(3);
    expect(summary.hasList).toBe(true);
    expect(summary.total?.money.minor).toBe(450);
  });

  it("adds the extras written by hand to the count, and a missing price is counted, not guessed", () => {
    const summary = shoppingSummary(computeKitchen({ ...base, extras: [{ id: uuid(90), name: "Carta da forno di prova" }] }, MON, 7));
    expect(summary.items).toBe(4);
    expect(summary.total?.missing).toBe(1);
  });

  it("is «no list» (not «all covered») when nothing is planned, and 0 items when the pantry covers it", () => {
    const empty = shoppingSummary(computeKitchen({ ...base, plan: [], movements: [] }, MON, 7));
    expect(empty).toEqual({ items: 0, hasList: false, total: null });
    // Only Tuesday's milk, 250 ml, with 500 ml at home: planned, but nothing to buy.
    const covered = shoppingSummary(computeKitchen({ ...base, plan: PLAN.filter((p) => p.id === ID.tueSnack) }, TUE, 7));
    expect(covered.items).toBe(0);
    expect(covered.hasList).toBe(true);
  });

  it("leaves out the unreadable meal rows (the meals part reports them) and keeps the other warnings", () => {
    const meal = { kind: "unreadable", row: { collection: "plan_items", id: "a", reason: "x" } } as const;
    const stock = { kind: "unreadable", row: { collection: "stock_movements", id: "b", reason: "x" } } as const;
    const total = { kind: "total", reason: "x" } as const;
    expect(shoppingProblems([meal, stock, total])).toEqual([stock, total]);
  });
});

describe("icuToday", () => {
  const run = (id: string, dayOf: string, startMinute: number): Activity => ({ id, source: "intervals", sport: "running", day: day(dayOf), startMinute, durationSeconds: 1800 });
  const steps = (n: number, dayOf: string, count: number): DailySteps => ({ id: uuid(n), day: day(dayOf), steps: count, source: "intervals", provenance: "measured", scope: "whole-day" });

  it("prefers today, the later session of the day, and otherwise the most recent day", () => {
    const activities = [run("old", "2026-10-30", 900), run("morning", "2026-11-02", 420), run("evening", "2026-11-02", 1080)];
    expect(icuToday(activities, [steps(1, "2026-11-01", 5000), steps(2, "2026-11-02", 8000)], MON)).toMatchObject({ activity: { id: "evening" }, steps: { steps: 8000 } });
    expect(icuToday([run("old", "2026-10-30", 900), run("older", "2026-10-28", 100)], [steps(1, "2026-10-29", 5000)], MON)).toMatchObject({ activity: { id: "old" }, steps: { steps: 5000 } });
  });

  it("is empty without data, and ignores days after today", () => {
    expect(icuToday([], [], MON)).toEqual({ activity: null, steps: null });
    expect(icuToday([run("future", "2026-11-05", 0)], [steps(1, "2026-11-05", 1000)], MON)).toEqual({ activity: null, steps: null });
  });
});

describe("the meal of this hour", () => {
  it.each([[0, "snack"], [4, "breakfast"], [10, "breakfast"], [11, "lunch"], [14, "lunch"], [15, "snack"], [17, "snack"], [18, "dinner"], [23, "dinner"]])("at %i it is %s", (hour, slot) => {
    expect(slotAt(hour)).toBe(slot);
  });
});
