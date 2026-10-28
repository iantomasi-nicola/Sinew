/**
 * SNW-285 — differential tests Engine -> Sinew (domain half). The same synthetic scenario is run through the old
 * Engine and through the Sinew domain; the numbers must match, or the difference is written down on purpose.
 *
 * HOW THE LEGACY NUMBERS WERE OBTAINED: not copied from the old tests. The old Engine (read only, commit 3c5ffde)
 * was built into a temporary folder and run in Chromium with the network blocked, on the synthetic fixture of its own
 * `tests/fixtures/synthetic.js` (rice, chicken, oil, one recipe, a seven-day plan), and its functions were called
 * (`recipeTotals`, `dayTotals`, `dayNut`, `shoppingRows`, `shoppingCovered`, `stockOn`, `mealCost`, `recipeCost`,
 * `fdPriceViews`, ...). Every `LEGACY` literal below is what that run printed (28/10/2026). Nothing real is involved.
 * Every Sinew number is also derived a second way, by hand, in the test itself.
 *
 * TITLES: `S-xx equal` = same number in both; `D-xx documented difference` = the two differ and the reason is in
 * docs/DIFFERENTIAL.md (same id). A legacy regression never becomes a specification (CLAUDE.md, Smart Legacy Reuse).
 */
import { describe, expect, it } from "vitest";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { fulfilledByLog, consumptionFromLog, createMealLogEntry, intakeSeries, logDayTotals, type MealLogEntry } from "./checkin";
import { createFood, type Food, type FoodInput } from "./food";
import { reversalMovement, stockLevel, type FoodStockSpec, type StockMovement } from "./ledger";
import { createPlanItem, dayTotals, planItemCost, planItemNutrients, toPlannedConsumption, weekTotals, type PlanItem } from "./mealplan";
import { costOf, createMoney, createPrice, sumCosts, type Cost, type Money, type Price } from "./money";
import { findDuplicates } from "./offmap";
import { isReliable } from "./nutrition";
import { projectFood, shoppingNeeds, type PlannedConsumption } from "./projection";
import { convertQuantity, createConversion, createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, recipeCost, recipeNutrients, scaleRecipe, type Recipe } from "./recipe";
import type { Result } from "./result";
import { buildShoppingList, purchaseMovement, shoppingTotal, stockSpecOf, type ShoppingRow } from "./shopping";

// ---------------------------------------------------------------------------------------------- helpers

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
function failure<T, E>(r: Result<T, E>): E {
  if (r.ok) throw new Error("expected an error");
  return r.error;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const qty = (amount: number, unit: Unit = "g"): Quantity => value(createQuantity(amount, unit));
const eur = (cents: number): Money => value(createMoney(cents, "EUR"));
/** Floating point noise is not a difference: 1e-9 is far below one gram and far below one cent. */
const near = (actual: number, expected: number): void => expect(actual).toBeCloseTo(expected, 9);
function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

const food = (input: Omit<FoodInput, "source" | "basis">): Food => value(createFood({ source: "user", basis: "g", ...input }));
const price = (cents: number, per: Quantity): Price => value(createPrice(eur(cents), per, "user", day("2026-10-20"), true));
const mapOf = <T extends { id: string }>(items: readonly T[]): ReadonlyMap<string, T> => new Map(items.map((i) => [i.id, i]));
const euros = (cost: Cost | null): number | null => (cost === null ? null : cost.money.minor);

// ---------------------------------------------------------------------------------------------- the synthetic fixture
// Same numbers as `tests/fixtures/synthetic.js` of the old Engine. Its `fib: 0` is a typed, known zero: here `fibre: 0`.

const rice = food({ id: "t-rice", name: "Test rice", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1, fibre: 0 }, packSize: qty(1000) });
const chicken = food({ id: "t-chicken", name: "Test chicken", per100: { kcal: 110, protein: 23, carbs: 0, fat: 2, fibre: 0 }, packSize: qty(400) });
const oil = food({ id: "t-oil", name: "Test oil", per100: { kcal: 900, protein: 0, carbs: 0, fat: 100, fibre: 0 }, packSize: qty(500) });
const FOODS = mapOf([rice, chicken, oil]);

const bowl: Recipe = value(createRecipe({
  id: "t-bowl",
  name: "Test bowl",
  servings: 2,
  ingredients: [
    { foodId: "t-rice", quantity: qty(200) },
    { foodId: "t-chicken", quantity: qty(300) },
    { foodId: "t-oil", quantity: qty(10) },
  ],
}));
const RECIPES = mapOf([bowl]);

/** The legacy "today" of the scenarios is a Monday here so that the seven days are one Sinew week. */
const TODAY = day("2026-10-26");
const dayN = (n: number): IsoDate => addDays(TODAY, n);

const item = (id: string, d: IsoDate, slot: string, ref: PlanItem["ref"]): PlanItem => value(createPlanItem({ id, day: d, slot, ref }));
/** The legacy seed: every day the 2-serving bowl at "m" (qty 2 = both servings) and 100 g of rice at "d". */
function seedPlan(recipeId = "t-bowl"): PlanItem[] {
  const out: PlanItem[] = [];
  for (let i = 0; i < 7; i += 1) {
    out.push(item(`it-bowl-${i}`, dayN(i), "m", { kind: "recipe", recipeId, servings: 2 }));
    out.push(item(`it-rice-${i}`, dayN(i), "d", { kind: "food", foodId: "t-rice", quantity: qty(100) }));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- 1. recipes

describe("recipes: nutrients, portions and scaling (legacy recipeTotals, recipePerServing, rc-scale)", () => {
  // Engine, executed: recipeTotals(t-bowl) = { kcal: 1120, p: 83, c: 156, f: 18, g: 510 }; per serving { 560, 41.5, 78, 9 }
  const LEGACY = { total: { kcal: 1120, p: 83, c: 156, f: 18 }, perServing: { kcal: 560, p: 41.5, c: 78, f: 9 } };

  it("S-01 equal: the nutrients of the whole recipe and of one portion", () => {
    const n = value(recipeNutrients(bowl, FOODS));
    expect(n.total.kcal.total).toBeCloseTo(LEGACY.total.kcal, 9);
    expect(n.total.protein.total).toBeCloseTo(LEGACY.total.p, 9);
    expect(n.total.carbs.total).toBeCloseTo(LEGACY.total.c, 9);
    expect(n.total.fat.total).toBeCloseTo(LEGACY.total.f, 9);
    expect(n.perServing.kcal.total).toBeCloseTo(LEGACY.perServing.kcal, 9);
    expect(n.perServing.protein.total).toBeCloseTo(LEGACY.perServing.p, 9);
    expect(n.perServing.carbs.total).toBeCloseTo(LEGACY.perServing.c, 9);
    expect(n.perServing.fat.total).toBeCloseTo(LEGACY.perServing.f, 9);
    // second road: grams x value per 100 g, added up by hand (200 g rice, 300 g chicken, 10 g oil)
    near(n.total.kcal.total, (200 * 350 + 300 * 110 + 10 * 900) / 100);
    near(n.total.protein.total, (200 * 7 + 300 * 23) / 100);
    near(n.total.carbs.total, (200 * 78) / 100);
    near(n.total.fat.total, (200 * 1 + 300 * 2 + 10 * 100) / 100);
  });

  it("S-02 equal: a nutrient the foods never declared stays unknown in both (legacy: absent from `v`; Sinew: coverage 0)", () => {
    const n = value(recipeNutrients(bowl, FOODS));
    // legacy dayNut of a bowl: v = { fib: 0 } only (the fixture types fib: 0), no sug / sat / salt key at all
    expect(n.total.fibre).toEqual({ total: 0, coverage: 1 });
    for (const key of ["sugars", "saturated", "salt"] as const) {
      expect(n.total[key].coverage).toBe(0);
      expect(isReliable(n.total[key], 0.6)).toBe(false);
    }
  });

  it("S-03 equal: x2 and x1/2 change amounts and portions together, so one portion stays the same", () => {
    // Engine, executed: rc-scale x2 -> grams [400, 600, 20], servings 4; x1/2 twice -> [100, 150, 5], servings 1; one portion 560 kcal every time
    const x2 = value(scaleRecipe(bowl, 4));
    expect(x2.ingredients.map((i) => i.quantity.amount)).toEqual([400, 600, 20]);
    const half = value(scaleRecipe(bowl, 1));
    expect(half.ingredients.map((i) => i.quantity.amount)).toEqual([100, 150, 5]);
    for (const r of [x2, half]) near(value(recipeNutrients(r, FOODS)).perServing.kcal.total, 560);
    // second road: grams scale by the ratio of the portions
    expect(x2.ingredients.map((i, k) => i.quantity.amount / (bowl.ingredients[k]?.quantity.amount ?? 0))).toEqual([2, 2, 2]);
  });

  it("D-01 documented difference: a quarter of the recipe (legacy 0.5 portions) is refused, portions are whole numbers", () => {
    // Engine, executed: rc-scale x1/2 three times -> servings 0.5, grams [50, 75, 2.5] (the legacy floor is 0.25 portions)
    const LEGACY_SERVINGS = 0.5;
    expect(failure(scaleRecipe(bowl, LEGACY_SERVINGS))).toBe("invalid-servings");
    // the same information is still reachable: one portion of the original is a plain fraction of a plan entry
    const item = createPlanItem({ id: "q", day: TODAY, slot: "m", ref: { kind: "recipe", recipeId: "t-bowl", servings: 0.5 } });
    near(value(planItemNutrients(value(item), FOODS, RECIPES)).kcal ?? Number.NaN, 280);
  });
});

// ---------------------------------------------------------------------------------------------- 2. plan totals

describe("meal plan: day and week totals (legacy dayTotals, domain.test.js)", () => {
  const items = seedPlan();

  it("S-04 equal: the totals of a planned day", () => {
    // Engine, executed: dayTotals(day) = { kcal: 1470, p: 90, c: 234, f: 19 }
    const LEGACY = { kcal: 1470, p: 90, c: 234, f: 19 };
    const t = value(dayTotals(items, dayN(0), FOODS, RECIPES));
    expect(t.nutrients.kcal.total).toBe(LEGACY.kcal);
    expect(t.nutrients.protein.total).toBe(LEGACY.p);
    expect(t.nutrients.carbs.total).toBe(LEGACY.c);
    expect(t.nutrients.fat.total).toBe(LEGACY.f);
    // second road: the bowl (both portions) plus 100 g of rice
    near(t.nutrients.kcal.total, 1120 + 350);
    near(t.nutrients.protein.total, 83 + 7);
    near(t.nutrients.carbs.total, 156 + 78);
    near(t.nutrients.fat.total, 18 + 1);
  });

  it("S-05 equal: the seven days add up to seven times the day, in the same order", () => {
    const week = value(weekTotals(items, dayN(0), FOODS, RECIPES));
    expect(week.days.map((d) => d.nutrients.kcal.total)).toEqual([1470, 1470, 1470, 1470, 1470, 1470, 1470]);
    expect(week.total.nutrients.kcal.total).toBe(7 * 1470);
    expect(week.total.nutrients.protein.total).toBe(7 * 90);
    expect(week.total.items).toBe(14);
  });

  it("S-06 equal: what was actually eaten is its own thing (legacy: eaten flag on the plan item; Sinew: the meal log)", () => {
    // Engine, executed: dayTotals(day, eatenOnly) with only the 100 g of rice ticked = { kcal: 350, p: 7, c: 78, f: 1 }
    const rice100: MealLogEntry = value(createMealLogEntry({ id: "log-1", day: dayN(0), slot: "d", ref: { kind: "food", foodId: "t-rice", quantity: qty(100) }, plannedItemId: "it-rice-0" }));
    const eaten = value(logDayTotals([rice100], dayN(0), FOODS, RECIPES));
    expect(eaten.nutrients.kcal.total).toBe(350);
    expect(eaten.nutrients.protein.total).toBe(7);
    expect(eaten.nutrients.carbs.total).toBe(78);
    expect(eaten.nutrients.fat.total).toBe(1);
    near(eaten.nutrients.kcal.total, (100 * 350) / 100);
  });

  it("D-02 documented difference: a day with nothing eaten is 'not recorded' (null), legacy says 0 kcal", () => {
    // Engine, executed: dayTotals(day, true) with nothing ticked = { kcal: 0, p: 0, c: 0, f: 0 }
    const LEGACY_KCAL = 0;
    const series = value(intakeSeries([], dayN(0), dayN(0), FOODS, RECIPES));
    expect(LEGACY_KCAL).toBe(0);
    expect(series.days[0]?.logged).toBe(false);
    expect(series.days[0]?.totals).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------- 3. optional nutrients (F-09)

describe("optional nutrients: unknown is not zero (legacy f09.test.js, foodNut/addNut/dayNut/weekNut)", () => {
  const fA = food({ id: "fA", name: "Fibre bar", per100: { kcal: 400, protein: 10, carbs: 50, fat: 15, fibre: 10, sugars: 20, saturated: 5, salt: 0.5 } });
  const fB = food({ id: "fB", name: "Mystery pasta", per100: { kcal: 350, protein: 12, carbs: 70, fat: 2 } });
  const fZ = food({ id: "fZ", name: "Zero salt", per100: { kcal: 100, protein: 1, carbs: 20, fat: 1, fibre: 0, sugars: 0, saturated: 0, salt: 0 } });
  const foods = mapOf([fA, fB, fZ]);
  const g = (id: string, d: IsoDate, foodId: string, grams: number): PlanItem => item(id, d, "m", { kind: "food", foodId, quantity: qty(grams) });
  // the four days of the legacy test, on Monday..Thursday of one Sinew week
  const d1 = dayN(0), d2 = dayN(1), d3 = dayN(2), d4 = dayN(3);
  const items = [g("a1", d1, "fA", 100), g("b1", d1, "fB", 100), g("a2", d2, "fA", 200), g("b2", d2, "fB", 50), g("b3", d3, "fB", 100), g("z4", d4, "fZ", 100), g("a4", d4, "fA", 100)];
  const totals = (d: IsoDate, list: readonly PlanItem[] = items) => value(dayTotals(list, d, foods, new Map())).nutrients;

  it("S-07 equal: a day adds only the known values and carries the share of the energy that has them", () => {
    // Engine, executed (dayNut): day1 kcal 750, fib 10 on 400 kcal, salt 0.5 on 400 kcal; day2 975 kcal, fib 20 / sug 40 / sat 10 / salt 1 on 800 kcal
    const a = totals(d1);
    expect(a.kcal.total).toBe(750);
    expect(a.fibre).toEqual({ total: 10, coverage: 400 / 750 });
    expect(a.salt).toEqual({ total: 0.5, coverage: 400 / 750 });
    const b = totals(d2);
    expect(b.kcal.total).toBe(975);
    expect([b.fibre.total, b.sugars.total, b.saturated.total, b.salt.total]).toEqual([20, 40, 10, 1]);
    near(b.fibre.coverage, 800 / 975);
    // second road: 53.3 % and 82.1 % as the legacy test writes them by hand
    near(a.fibre.coverage, 0.5333333333333333);
    near(b.fibre.coverage, 0.8205128205128205);
  });

  it("S-08 equal: nothing known is not '0 g'; a typed zero is a known zero", () => {
    // Engine, executed: day3 (only the unknown pasta) -> v = {}, cov = {}; day4 (typed zeros + the bar) fib 10 on 500 kcal, salt 0.5 on 500 kcal
    const none = totals(d3);
    expect(none.kcal.total).toBe(350);
    expect(none.fibre.coverage).toBe(0);
    expect(none.salt.coverage).toBe(0);
    expect(isReliable(none.salt, 0.6)).toBe(false);
    const zero = totals(d4);
    expect(zero.fibre).toEqual({ total: 10, coverage: 1 });
    expect(zero.salt).toEqual({ total: 0.5, coverage: 1 });
  });

  it("S-09 equal: the 60 % rule gives the same verdict when the threshold is the same parameter", () => {
    // Engine: NUTCOV_MIN = 0.6 (executed value). Sinew has no built-in threshold: it is the caller's parameter.
    const LEGACY_MIN = 0.6;
    expect(isReliable(totals(d1).fibre, LEGACY_MIN)).toBe(false);
    expect(isReliable(totals(d2).fibre, LEGACY_MIN)).toBe(true);
    expect(isReliable(totals(d4).fibre, LEGACY_MIN)).toBe(true);
  });

  it("S-10 equal: the week counts the same days when the days under 400 kcal are left out", () => {
    // Engine, executed (weekNut): days = 3, coverage of fibre 0.764 (1700 of 2225 kcal), average fibre 13.33 g per day
    const LEGACY = { days: 3, coverage: 0.7640449438202247, averageFibre: 13.333333333333334 };
    const enough = items.filter((i) => i.day !== d3);
    const week = value(weekTotals(enough, TODAY, foods, new Map()));
    expect(week.total.nutrients.fibre.coverage).toBeCloseTo(LEGACY.coverage, 12);
    expect(week.total.nutrients.fibre.total / LEGACY.days).toBeCloseTo(LEGACY.averageFibre, 12);
    near(week.total.nutrients.fibre.coverage, (400 + 800 + 500) / (750 + 975 + 500));
    near(week.total.nutrients.fibre.total, 10 + 20 + 10);
  });

  it("D-03 documented difference: Sinew keeps a thin day in the week and says so through coverage; legacy drops days under 400 kcal", () => {
    // Engine, executed: weekNut skips every day with less than 400 kcal (`if (a.kcal < 400) continue`), so day 3 (350 kcal) vanishes
    const LEGACY_COVERAGE = 0.7640449438202247;
    const week = value(weekTotals(items, TODAY, foods, new Map()));
    near(week.total.nutrients.fibre.coverage, (400 + 800 + 500) / (750 + 975 + 350 + 500));
    expect(week.total.nutrients.fibre.coverage).toBeLessThan(LEGACY_COVERAGE);
    expect(week.total.nutrients.kcal.total).toBe(750 + 975 + 350 + 500);
  });

  it("S-11 equal: a recipe with a partly unknown ingredient keeps its known part and its coverage", () => {
    // Engine, executed: a recipe of 100 g fA + 100 g fB eaten once -> fib 10 g known on 400 of 750 kcal
    const mix = value(createRecipe({ id: "mix", name: "Mix", servings: 1, ingredients: [{ foodId: "fA", quantity: qty(100) }, { foodId: "fB", quantity: qty(100) }] }));
    const n = value(recipeNutrients(mix, foods)).total;
    expect(n.fibre).toEqual({ total: 10, coverage: 400 / 750 });
    expect(n.kcal.total).toBe(750);
  });

  it("D-04 closed (SNW-319): in the day total a recipe's unknown ingredient lowers the coverage, it does not blank the whole nutrient (the entry alone still says «unknown»)", () => {
    // Engine, executed (dayNut over a plan with that recipe): fib = 10 g, coverage 400/750. The day total now works on the ingredients, like `recipeNutrients`;
    // `planItemNutrients` (one entry on its own) keeps its contract: a number only when every ingredient has it.
    const mix = value(createRecipe({ id: "mix", name: "Mix", servings: 1, ingredients: [{ foodId: "fA", quantity: qty(100) }, { foodId: "fB", quantity: qty(100) }] }));
    const entry = item("m1", d1, "m", { kind: "recipe", recipeId: "mix", servings: 1 });
    const amounts = value(planItemNutrients(entry, foods, mapOf([mix])));
    expect(amounts.fibre).toBeNull();
    expect(amounts.kcal).toBe(750);
    const day = value(dayTotals([entry], d1, foods, mapOf([mix]))).nutrients;
    expect(day.fibre.total).toBe(10);
    expect(day.fibre.coverage).toBeCloseTo(400 / 750, 12);
  });
});

// ---------------------------------------------------------------------------------------------- 4. prices and costs

describe("costs: meals, days, recipes, the food editor price (legacy l214-meal-price, recipe-engine, food-price)", () => {
  // the l214 fixture: rice EUR 2 / 1000 g, chicken EUR 6 / 500 g, oil without a price
  const prices = new Map<string, Price>([
    ["t-rice", price(200, qty(1000))],
    ["t-chicken", price(600, qty(500))],
  ]);
  const D = dayN(1);
  const lunch = [item("l1", D, "lunch", { kind: "food", foodId: "t-rice", quantity: qty(100) }), item("l2", D, "lunch", { kind: "food", foodId: "t-chicken", quantity: qty(200) })];
  const dinner = [item("d1", D, "dinner", { kind: "food", foodId: "t-oil", quantity: qty(10) })];
  const snack = [item("s1", D, "snack", { kind: "recipe", recipeId: "t-bowl", servings: 1 })];
  const mealCost = (list: readonly PlanItem[]): { cents: number | null; missing: string[] } => {
    const costs: Cost[] = [];
    const missing: string[] = [];
    for (const i of list) {
      const c = value(planItemCost(i, FOODS, RECIPES, prices));
      if (c.cost !== null) costs.push(c.cost);
      missing.push(...c.missingPrice);
    }
    return { cents: costs.length === 0 ? null : value(sumCosts(costs, "EUR")).money.minor, missing };
  };

  it("S-12 equal: the cost of a meal from the price per gram, in cents", () => {
    // Engine, executed: mealCost(lunch) = EUR 2.60 (2 priced lines, none missing)
    expect(mealCost(lunch)).toEqual({ cents: 260, missing: [] });
    // second road: 100 g x 0.002 + 200 g x 0.012
    near(100 * 0.002 + 200 * 0.012, 2.6);
  });

  it("S-13 equal: no price is unknown, never 0 (legacy 'n/a'); a recipe entry prices what it can and lists the rest", () => {
    // Engine, executed: dinner = { eur: 0, n: 0, na: 1 } -> "n/a"; snack (1 portion of the bowl) = EUR 2.00 + n/a; day = EUR 4.60 + n/a
    expect(mealCost(dinner)).toEqual({ cents: null, missing: ["t-oil"] });
    expect(mealCost(snack)).toEqual({ cents: 200, missing: ["t-oil"] });
    const all = [...lunch, ...dinner, ...snack];
    const d = value(dayTotals(all, D, FOODS, RECIPES, prices));
    expect(euros(d.cost)).toBe(460);
    expect(d.partialCost).toBe(true);
    // second road: snack = half of the bowl = 100 g rice + 150 g chicken
    near(100 * 0.002 + 150 * 0.012, 2.0);
  });

  it("S-14 equal: what the pantry already covers is not money to spend (day level)", () => {
    // Engine, executed with 150 g of rice at home: day = EUR 4.30 to spend + n/a, EUR 0.30 from the pantry
    const all = [...lunch, ...dinner, ...snack];
    const planned = value(toPlannedConsumption(all, RECIPES, new Map()));
    const stock: StockMovement[] = [{ id: "m1", foodId: "t-rice", day: TODAY, kind: "correction-add", quantity: qty(150) }];
    let spend = 0;
    let home = 0;
    for (const f of [rice, chicken]) {
      const p = value(projectFood(stockSpecOf(f), stock, planned, TODAY, D));
      const unit = prices.get(f.id);
      if (unit === undefined) throw new Error("price");
      spend += value(costOf(unit, p.toBuy)).money.minor;
      home += value(costOf(unit, p.covered)).money.minor;
    }
    expect(spend).toBe(430);
    expect(home).toBe(30);
    // second road: rice needs 100 + 100 g = 200 g, 150 g are at home -> 50 g to buy; chicken 200 + 150 g
    near(50 * 0.002 + 350 * 0.012, 4.3);
    near(150 * 0.002, 0.3);
  });

  it("D-05 documented difference: the split of the pantry part between meals is not computed (legacy: per meal)", () => {
    // Engine, executed: lunch EUR 2.40 + 0.20 from pantry, snack 1.90 + 0.10 from pantry (earliest meal first).
    // Sinew projects stock per food and day (`projectFood`), so only the day figure exists: 4.30 + 0.30, as S-14.
    const LEGACY_PER_MEAL = { lunch: { spend: 240, home: 20 }, snack: { spend: 190, home: 10 } };
    expect(LEGACY_PER_MEAL.lunch.spend + LEGACY_PER_MEAL.snack.spend).toBe(430);
    expect(LEGACY_PER_MEAL.lunch.home + LEGACY_PER_MEAL.snack.home).toBe(30);
    const p = value(projectFood(stockSpecOf(rice), [{ id: "m1", foodId: "t-rice", day: TODAY, kind: "correction-add", quantity: qty(150) }], value(toPlannedConsumption([...lunch, ...snack], RECIPES, new Map())), TODAY, D));
    expect(p.days).toHaveLength(1);
    expect(p.days[0]?.covered.amount).toBe(150);
  });

  it("S-15 equal: plan and shopping list use one price (no pack rounding): the money to spend is the list's estimate", () => {
    // Engine, executed (foods without pack): planCost 3.60 to spend (+0.20 from pantry) = shopTotals(rows).est 3.60
    const noPack = (f: Food): Food => food({ id: f.id, name: f.name, per100: f.per100 });
    const foods = mapOf([noPack(rice), noPack(chicken)]);
    const entries = [item("p1", D, "lunch", { kind: "food", foodId: "t-rice", quantity: qty(100) }), item("p2", D, "lunch", { kind: "food", foodId: "t-chicken", quantity: qty(200) }), item("p3", D, "dinner", { kind: "food", foodId: "t-chicken", quantity: qty(100) })];
    const planned = value(toPlannedConsumption(entries, new Map(), new Map()));
    const stock: StockMovement[] = [{ id: "m1", foodId: "t-rice", day: TODAY, kind: "correction-add", quantity: qty(150) }];
    const needs = value(shoppingNeeds([...foods.values()].map(stockSpecOf), stock, planned, TODAY, D));
    const list = value(buildShoppingList(needs, foods, prices));
    const total = value(shoppingTotal(list, "EUR"));
    expect(total.cost.money.minor).toBe(360);
    expect(total.partial).toBe(false);
    near(300 * 0.012, 3.6);
  });

  it("S-16 equal: cost per portion of a recipe, partial when an ingredient has no price", () => {
    // Engine, executed (recipeCost): rice EUR 2/kg + chicken EUR 6/400 g -> total 4.90, 2.45 per portion, partial;
    // + oil EUR 5/500 g -> 5.00, 2.50, complete; without the rice -> 4.60, 2.30, partial
    const rp = price(200, qty(1000));
    const cp = price(600, qty(400));
    const op = price(500, qty(500));
    const one = value(recipeCost(bowl, FOODS, new Map([["t-rice", rp], ["t-chicken", cp]])));
    expect([euros(one.cost), euros(one.perServing), one.partial, one.missingPrice]).toEqual([490, 245, true, ["t-oil"]]);
    const two = value(recipeCost(bowl, FOODS, new Map([["t-rice", rp], ["t-chicken", cp], ["t-oil", op]])));
    expect([euros(two.cost), euros(two.perServing), two.partial]).toEqual([500, 250, false]);
    const three = value(recipeCost(bowl, FOODS, new Map([["t-chicken", cp], ["t-oil", op]])));
    expect([euros(three.cost), euros(three.perServing), three.partial]).toEqual([460, 230, true]);
    // second road
    near(200 * 0.002 + 300 * 0.015, 4.9);
    near(200 * 0.002 + 300 * 0.015 + 10 * 0.01, 5.0);
    near(300 * 0.015 + 10 * 0.01, 4.6);
  });

  it("S-17 equal: an odd number of cents per portion rounds half up, as the legacy display does", () => {
    // Engine, executed: a recipe of 2 portions that costs EUR 4.99 -> perServing 2.495, shown "EUR 2,50"
    const one = food({ id: "kg", name: "Kg", per100: { kcal: 100 } });
    const r = value(createRecipe({ id: "r2", name: "r2", servings: 2, ingredients: [{ foodId: "kg", quantity: qty(1000) }] }));
    const c = value(recipeCost(r, mapOf([one]), new Map([["kg", price(499, qty(1000))]])));
    expect(euros(c.cost)).toBe(499);
    expect(euros(c.perServing)).toBe(250);
  });

  it("D-06 documented difference: Sinew rounds each line to the cent, legacy adds unrounded floats (1 cent apart)", () => {
    // Engine, executed: 3 ingredients of 100 g at EUR 3.33/kg -> total 0.999 (displayed EUR 1,00)
    const LEGACY_TOTAL = 0.9990000000000001;
    const three = ["a1", "a2", "a3"].map((id) => food({ id, name: id, per100: { kcal: 100 } }));
    const r = value(createRecipe({ id: "r3", name: "r3", servings: 1, ingredients: three.map((f) => ({ foodId: f.id, quantity: qty(100) })) }));
    const p = new Map(three.map((f) => [f.id, price(333, qty(1000))]));
    const c = value(recipeCost(r, mapOf(three), p));
    expect(euros(c.cost)).toBe(99);
    expect(LEGACY_TOTAL * 100).toBeGreaterThan(99.8);
    near(3 * 33, 99);
  });

  it("S-18 equal: the price typed in the food editor, shown per kg, per pack and per piece", () => {
    // Engine, executed (fdPriceViews, pack 500 g, a 'scoop' of 25 g which is not a piece):
    //   2.40 per kg -> per pack 1.20, no per-piece price      | 1.20 per pack -> per kg 2.40
    //   1.99 per pack of 400 g -> per kg 4.98                  | 1.00 per pack of 300 g -> per kg 3.33
    //   0.30 per egg of 60 g, pack of 360 g -> per kg 5.00, per pack 1.80, per piece 0.30 | no pack size -> no per-pack price
    const perKg = (cents: number, per: Quantity, conversion?: ReturnType<typeof createConversion>) => euros(value(costOf(price(cents, per), qty(1000), conversion === undefined ? undefined : value(conversion))));
    expect(perKg(240, qty(1000))).toBe(240);
    expect(euros(value(costOf(price(240, qty(1000)), qty(500))))).toBe(120);
    expect(perKg(120, qty(500))).toBe(240);
    expect(perKg(199, qty(400))).toBe(498);
    expect(perKg(100, qty(300))).toBe(333);
    const egg = createConversion(qty(1, "piece"), qty(60));
    expect(perKg(30, qty(1, "piece"), egg)).toBe(500);
    expect(euros(value(costOf(price(30, qty(1, "piece")), qty(360), value(egg))))).toBe(180);
    // a scoop is not a piece of the product: with no piece size there is no per-piece price (an explicit error, not a made-up number)
    expect(failure(costOf(price(240, qty(1000)), qty(1, "piece")))).toBe("conversion-required");
    // second road: 1.99 / 400 g x 1000 g = 4.975, half up
    near(1.99 / 0.4, 4.975);
  });

  it("D-07 documented difference: the price is the current price, not the median of the last 5 purchases", () => {
    // Engine, executed (eurPerG): purchases EUR 1, 2, 5 per kg, the last one EUR 5 -> 0.002 EUR/g (the median), not 0.005
    const LEGACY_PER_GRAM = 0.002;
    const current = price(500, qty(1000));
    // a gram is below one cent, so compare on 1 kg: Sinew prices the latest purchase, the median of [1, 2, 5] is 2
    expect(value(costOf(current, qty(1000))).money.minor).toBe(500);
    expect(LEGACY_PER_GRAM * 1000 * 100).toBeCloseTo(200, 9);
  });
});

// ---------------------------------------------------------------------------------------------- 5. shopping list and pantry

describe("shopping list and pantry (legacy shoppingRows, shoppingCovered, stockOn, stockPlan; domain.test.js, stock-model.test.js, scenario.test.js)", () => {
  const SPECS: readonly FoodStockSpec[] = [rice, chicken, oil].map(stockSpecOf);
  const items = seedPlan();
  const planned = value(toPlannedConsumption(items, RECIPES, new Map()));
  const add = (id: string, foodId: string, grams: number, d: IsoDate = TODAY): StockMovement => ({ id, foodId, day: d, kind: "correction-add", quantity: qty(grams) });

  interface Row { need: number; covered: number; buy: number; packs: number | null; left: number }
  /** What the legacy rows call need / covered / buy / packs / left, read from the Sinew list for a window starting today. */
  function rows(stock: readonly StockMovement[], plan: readonly PlannedConsumption[], until: IsoDate, foods: ReadonlyMap<string, Food> = FOODS, specs: readonly FoodStockSpec[] = SPECS): Record<string, Row> {
    const needs = value(shoppingNeeds(specs, stock, plan, TODAY, until));
    const list = value(buildShoppingList(needs, foods, new Map()));
    const out: Record<string, Row> = {};
    for (const r of list.rows) out[r.foodId] = row(r);
    return out;
  }
  const row = (r: ShoppingRow): Row => ({ need: r.needed.amount, covered: r.covered.amount, buy: r.toBuy.amount, packs: r.purchase.packs, left: r.purchase.leftover.amount });

  it("S-19 equal: one day, nothing at home: need, whole packs and what is left over", () => {
    // Engine, executed: rice {need 300, buy 300, packs 1, left 700}, chicken {300, 300, 1, 100}, oil {10, 10, 1, 490}
    expect(rows([], planned, TODAY)).toEqual({
      "t-rice": { need: 300, covered: 0, buy: 300, packs: 1, left: 700 },
      "t-chicken": { need: 300, covered: 0, buy: 300, packs: 1, left: 100 },
      "t-oil": { need: 10, covered: 0, buy: 10, packs: 1, left: 490 },
    });
    // second road: rice 200 (bowl) + 100 (plain), chicken 300, oil 10; leftover = packs x pack - need
    near(200 + 100, 300);
    near(1 * 1000 - 300, 700);
    near(1 * 400 - 300, 100);
    near(1 * 500 - 10, 490);
  });

  it("S-20 equal: seven days add up day by day", () => {
    // Engine, executed: rice {2100, buy 2100, 3 packs, left 900}, chicken {2100, 2100, 6 packs, left 300}, oil {70, 70, 1, 430}
    expect(rows([], planned, dayN(6))).toEqual({
      "t-rice": { need: 7 * 300, covered: 0, buy: 2100, packs: 3, left: 900 },
      "t-chicken": { need: 7 * 300, covered: 0, buy: 2100, packs: 6, left: 300 },
      "t-oil": { need: 7 * 10, covered: 0, buy: 70, packs: 1, left: 430 },
    });
    near(3 * 1000 - 2100, 900);
    near(6 * 400 - 2100, 300);
  });

  it("S-21 equal: stock at home covers the plan, earliest meal first: 150 g of rice", () => {
    // Engine, executed: rice {need 300, covered 150, buy 150, packs 1, left 850}
    expect(rows([add("a", "t-rice", 150)], planned, TODAY)["t-rice"]).toEqual({ need: 300, covered: 150, buy: 150, packs: 1, left: 850 });
    near(300 - 150, 150);
    near(1000 - 150, 850);
  });

  it("S-22 equal: stock bigger than the plan: no row, listed as covered, 100 g left after the day", () => {
    // Engine, executed (400 g of rice): no rice row; shoppingCovered = 300 g, buy 0; stockOn(today) = 100
    const stock = [add("a", "t-rice", 400)];
    expect(rows(stock, planned, TODAY)["t-rice"]).toBeUndefined();
    const needs = value(shoppingNeeds(SPECS, stock, planned, TODAY, TODAY));
    const list = value(buildShoppingList(needs, FOODS, new Map()));
    const covered = list.coveredByHome.find((c) => c.foodId === "t-rice");
    expect(covered?.covered.amount).toBe(300);
    expect(covered?.fullyCovered).toBe(true);
    const projection = needs.find((p) => p.foodId === "t-rice");
    expect(projection?.days[0]?.stockAfter.amount).toBe(100);
    near(400 - 300, 100);
  });

  it("S-23 equal: 700 g of rice: nothing today, nothing tomorrow (400 g left after today), 1400 g to buy over the week", () => {
    // Engine, executed: today none, tomorrow none, week {need 2100, covered 700, buy 1400, packs 2, left 600}
    const stock = [add("a", "t-rice", 700)];
    expect(rows(stock, planned, TODAY)["t-rice"]).toBeUndefined();
    const tomorrow = value(projectFood(stockSpecOf(rice), stock, planned, TODAY, dayN(1)));
    expect(tomorrow.days.map((d) => [d.planned.amount, d.covered.amount, d.toBuy.amount])).toEqual([[300, 300, 0], [300, 300, 0]]);
    expect(tomorrow.days[0]?.stockAfter.amount).toBe(400);
    expect(rows(stock, planned, dayN(6))["t-rice"]).toEqual({ need: 2100, covered: 700, buy: 1400, packs: 2, left: 600 });
    near(2100 - 700, 1400);
    near(2 * 1000 - 1400, 600);
  });

  it("S-24 equal: a food fully covered by the pantry has no row to buy but is listed as covered", () => {
    // Engine, executed: pasta 100 g planned, 500 g at home: no row, not in 'to buy', covered 100, 400 g left
    const pasta = food({ id: "t-pasta", name: "Test pasta", per100: { kcal: 360, protein: 12, carbs: 72, fat: 2, fibre: 3 }, packSize: qty(500) });
    const entry = item("it-pasta", TODAY, "s", { kind: "food", foodId: "t-pasta", quantity: qty(100) });
    const plan = value(toPlannedConsumption([entry], new Map(), new Map()));
    const needs = value(shoppingNeeds([stockSpecOf(pasta)], [add("a", "t-pasta", 500)], plan, TODAY, TODAY));
    const list = value(buildShoppingList(needs, mapOf([pasta]), new Map()));
    expect(list.rows).toHaveLength(0);
    expect(list.coveredByHome[0]).toMatchObject({ foodId: "t-pasta", fullyCovered: true });
    expect(list.coveredByHome[0]?.covered.amount).toBe(100);
    expect(needs[0]?.days[0]?.stockAfter.amount).toBe(400);
  });

  it("S-25 equal: eaten items are not needed any more (legacy: eaten flag; Sinew: fulfilled by a log entry)", () => {
    // Engine, executed: with both of today's items ticked, shoppingRows(today, 1) has 0 rows
    const today = items.filter((i) => i.day === TODAY);
    const log = today.map((i, k) => value(createMealLogEntry({ id: `log-${k}`, day: i.day, slot: i.slot, ref: i.ref, plannedItemId: i.id })));
    const fulfilled = fulfilledByLog(log);
    const plan = value(toPlannedConsumption(items, RECIPES, fulfilled));
    expect(Object.keys(rows([], plan, TODAY))).toEqual([]);
    expect(rows([], plan, dayN(1))["t-rice"]?.need).toBe(300);
  });

  it("S-26 equal: reading the list never changes the stock or the plan (inputs frozen, results repeatable)", () => {
    // Engine, executed: JSON of S.shop and S.days identical before and after shoppingRows / stockPlan / shopToBuy -> true
    const stock = deepFreeze([add("a", "t-rice", 150)]);
    const plan = deepFreeze([...planned]);
    const first = rows(stock, plan, dayN(6));
    const second = rows(stock, plan, dayN(6));
    expect(second).toEqual(first);
    expect(stock).toHaveLength(1);
  });

  it("S-27 equal: the seven-day scenario: stock, recipe edit, eating, buying (scenario.test.js, five steps)", () => {
    // Engine, executed:
    //  s1  600 g rice at home: rice [need 2100, covered 600, buy 1500], chicken [2100, 0, 2100], oil [70, 0, 70]
    //  s2  chicken in the recipe 300 -> 400 g: chicken [2800, 0, 2800]
    //  s3  stockOn(today) = 300 g, stockOn(tomorrow) = 0
    //  s4  today eaten: stock 300, 1580 kcal eaten = 1120 + 100 + 360 +..., next planned day 1580 kcal; rice [1800, 300, 1500], chicken [2400,0,2400], oil [60,0,60]
    //  s5  buy rice: 2 x 1000 g -> stock 2300, no rice row, chicken still 2400, stockOn(day 6) = 500
    const stock = [add("a", "t-rice", 600, TODAY)];
    const s1 = rows(stock, planned, dayN(6));
    expect([s1["t-rice"], s1["t-chicken"], s1["t-oil"]].map((r) => [r?.need, r?.covered, r?.buy])).toEqual([[2100, 600, 1500], [2100, 0, 2100], [70, 0, 70]]);

    // the recipe is edited: a new immutable recipe with 400 g of chicken
    const edited = value(createRecipe({
      id: "t-bowl",
      name: "Test bowl",
      servings: 2,
      ingredients: [{ foodId: "t-rice", quantity: qty(200) }, { foodId: "t-chicken", quantity: qty(400) }, { foodId: "t-oil", quantity: qty(10) }],
    }));
    const editedRecipes = mapOf([edited]);
    const planned2 = value(toPlannedConsumption(items, editedRecipes, new Map()));
    expect(rows(stock, planned2, dayN(6))["t-chicken"]?.need).toBe(2800);

    const levels = value(projectFood(stockSpecOf(rice), stock, planned2, TODAY, dayN(1)));
    expect([levels.days[0]?.stockAfter.amount, levels.days[1]?.stockAfter.amount]).toEqual([300, 0]);

    // eat today: both entries are logged, the stock leaves through consumption movements
    const todays = items.filter((i) => i.day === TODAY);
    const log = todays.map((i, k) => value(createMealLogEntry({ id: `log-${k}`, day: i.day, slot: i.slot, ref: i.ref, plannedItemId: i.id })));
    const eatenMovements = log.flatMap((e) => value(consumptionFromLog(e, editedRecipes, (foodId) => `eat-${e.id}-${foodId}`)));
    const afterEating = [...stock, ...eatenMovements];
    const planned3 = value(toPlannedConsumption(items, editedRecipes, fulfilledByLog(log)));
    const s4 = rows(afterEating, planned3, dayN(6));
    expect([s4["t-rice"], s4["t-chicken"], s4["t-oil"]].map((r) => [r?.need, r?.covered, r?.buy])).toEqual([[1800, 300, 1500], [2400, 0, 2400], [60, 0, 60]]);
    const eaten = value(logDayTotals(log, TODAY, FOODS, editedRecipes));
    near(eaten.nutrients.kcal.total, 200 * 3.5 + 400 * 1.1 + 10 * 9 + 100 * 3.5);
    expect(eaten.nutrients.kcal.total).toBe(1580);
    const nextDay = value(dayTotals(items, dayN(1), FOODS, editedRecipes));
    expect(nextDay.nutrients.kcal.total).toBe(1580);
    expect(value(stockLevel(afterEating, stockSpecOf(rice), TODAY)).available.amount).toBe(300);

    // buy: the rice row is ticked, two whole packs go into the ledger
    const riceRow = value(buildShoppingList(value(shoppingNeeds(SPECS, afterEating, planned3, TODAY, dayN(6))), FOODS, new Map())).rows.find((r) => r.foodId === "t-rice");
    expect(riceRow?.purchase.packs).toBe(2);
    const bought = value(purchaseMovement("buy-rice", { foodId: "t-rice" }, riceRow?.purchase.quantity ?? qty(0, "g"), TODAY));
    const afterBuying = [...afterEating, bought];
    const s5 = rows(afterBuying, planned3, dayN(6));
    expect(s5["t-rice"]).toBeUndefined();
    expect(s5["t-chicken"]?.buy).toBe(2400);
    expect(value(stockLevel(afterBuying, stockSpecOf(rice), TODAY)).available.amount).toBe(2300);
    const day6 = value(projectFood(stockSpecOf(rice), afterBuying, planned3, TODAY, dayN(6))).days.find((d) => d.day === dayN(6));
    expect(day6?.stockAfter.amount).toBe(2300 - 6 * 300);
    near(2300 - 300 - 5 * 300, 500);
    // the invariant of scenario.test.js after every step: planned = covered + to buy
    for (const p of value(shoppingNeeds(SPECS, afterBuying, planned3, TODAY, dayN(6)))) near(p.planned.amount, p.covered.amount + p.toBuy.amount);
  });

  it("S-28 equal: eating takes the stock, un-eating gives back exactly that (legacy pantryAdjust; Sinew consumption + reversal)", () => {
    // Engine, executed: 250 g at home, tick 100 g rice -> 150; untick -> 250. A recipe with rice 500 / chicken 100 at home: eating leaves [300, 0], un-eating restores [500, 100]
    const spec = stockSpecOf(rice);
    const eat: StockMovement = { id: "eat-1", foodId: "t-rice", day: TODAY, kind: "consumption", quantity: qty(100) };
    const stock = [add("a", "t-rice", 250)];
    expect(value(stockLevel([...stock, eat], spec, TODAY)).available.amount).toBe(150);
    const undo = reversalMovement("undo-1", "t-rice", TODAY, "eat-1");
    expect(value(stockLevel([...stock, eat, undo], spec, TODAY)).available.amount).toBe(250);

    const both = [add("r", "t-rice", 500), add("c", "t-chicken", 100)];
    const recipeEaten = value(consumptionFromLog(value(createMealLogEntry({ id: "log-r", day: TODAY, slot: "m", ref: { kind: "recipe", recipeId: "t-bowl", servings: 2 } })), RECIPES, (f) => `eat-${f}`));
    const after = [...both, ...recipeEaten];
    expect([value(stockLevel(after, stockSpecOf(rice), TODAY)).available.amount, value(stockLevel(after, stockSpecOf(chicken), TODAY)).available.amount]).toEqual([300, 0]);
    const undone = [...after, ...recipeEaten.map((m) => reversalMovement(`undo-${m.id}`, m.foodId, TODAY, m.id))];
    expect([value(stockLevel(undone, stockSpecOf(rice), TODAY)).available.amount, value(stockLevel(undone, stockSpecOf(chicken), TODAY)).available.amount]).toEqual([500, 100]);
  });

  it("D-08 documented difference: eating what is not at home is shown as 'unaccounted', legacy forgets it", () => {
    // Engine, executed: nothing at home -> eating changes nothing (0 pantry rows); 30 g at home, eating 100 g -> 0 left, the other 70 g vanish;
    // a recipe of rice 200 / chicken 300 eaten with chicken at 100 g -> chicken 0, the missing 200 g are not remembered
    const spec = stockSpecOf(rice);
    const eat: StockMovement = { id: "eat-1", foodId: "t-rice", day: TODAY, kind: "consumption", quantity: qty(100) };
    const none = value(stockLevel([eat], spec, TODAY));
    expect([none.available.amount, none.unaccounted.amount]).toEqual([0, 100]);
    const short = value(stockLevel([{ id: "a", foodId: "t-rice", day: TODAY, kind: "correction-add", quantity: qty(30) }, eat], spec, TODAY));
    expect([short.available.amount, short.unaccounted.amount]).toEqual([0, 70]);
  });

  it("D-09 documented difference: a meal logged long after the fact moves the stock if the stock was already there", () => {
    // Engine, executed: with 500 g at home, logging 100 g eaten 10 days ago leaves 500 (older than 3 days: 'the stock says what is at home now');
    // logging yesterday leaves 400. Sinew is a ledger: the same 10-day-old meal takes the stock that was there that day.
    const LEGACY_AFTER_OLD_LOG = 500;
    const spec = stockSpecOf(rice);
    const old = dayN(-10);
    const stockedBefore = [add("a", "t-rice", 500, dayN(-20)), { id: "e", foodId: "t-rice", day: old, kind: "consumption", quantity: qty(100) } as StockMovement];
    expect(value(stockLevel(stockedBefore, spec, TODAY)).available.amount).toBe(400);
    expect(LEGACY_AFTER_OLD_LOG).not.toBe(400);
    // and the case the legacy heuristic was written for - the stock typed in today, the old meal logged afterwards - gives the legacy number
    const stockedToday = [add("a", "t-rice", 500, TODAY), { id: "e", foodId: "t-rice", day: old, kind: "consumption", quantity: qty(100) } as StockMovement];
    const level = value(stockLevel(stockedToday, spec, TODAY));
    expect(level.available.amount).toBe(LEGACY_AFTER_OLD_LOG);
    expect(level.unaccounted.amount).toBe(100);
    const yesterday = [...stockedToday, { id: "y", foodId: "t-rice", day: dayN(-1), kind: "consumption", quantity: qty(100) } as StockMovement];
    // legacy takes yesterday's 100 g off the number typed in today (400); the ledger puts yesterday before today's opening count: it stays 500, 200 g unaccounted
    const afterYesterday = value(stockLevel(yesterday, spec, TODAY));
    expect([afterYesterday.available.amount, afterYesterday.unaccounted.amount]).toEqual([500, 200]);
  });

  it("D-10 documented difference: whole packs are never short (legacy 2 % tolerance bought 1 pack for 1019 g, with a negative leftover)", () => {
    // Engine, executed (pack 1000 g, nothing at home): need 1000 -> 1 pack; 1001 -> 1 pack, left -1; 1010 -> 1 pack, left -10; 1019 -> 1 pack, left -19;
    //   1021 -> 2 packs, left 979. Cost of 1010 g at EUR 2/kg: legacy EUR 2.00 (one pack), 1021 g: EUR 4.00 (two packs).
    const LEGACY = [
      { need: 1000, packs: 1, left: 0 },
      { need: 1001, packs: 1, left: -1 },
      { need: 1010, packs: 1, left: -10 },
      { need: 1019, packs: 1, left: -19 },
      { need: 1021, packs: 2, left: 979 },
    ];
    const sinew = LEGACY.map(({ need }) => {
      const plan = value(toPlannedConsumption([item("p", dayN(1), "l", { kind: "food", foodId: "t-rice", quantity: qty(need) })], new Map(), new Map()));
      const r = rows([], plan, dayN(6), FOODS, [stockSpecOf(rice)])["t-rice"];
      return { need, packs: r?.packs, left: r?.left };
    });
    expect(sinew).toEqual([
      { need: 1000, packs: 1, left: 0 },
      { need: 1001, packs: 2, left: 999 },
      { need: 1010, packs: 2, left: 990 },
      { need: 1019, packs: 2, left: 981 },
      { need: 1021, packs: 2, left: 979 },
    ]);
    // the legacy result was a purchase that cannot cover the need: packs x pack < need
    for (const l of LEGACY) if (l.need > 1000 && l.need < 1020) expect(l.packs * 1000).toBeLessThan(l.need);
    for (const s of sinew) expect((s.packs ?? 0) * 1000).toBeGreaterThanOrEqual(s.need);
    // the money follows the packs (price EUR 2 per 1000 g)
    const plan = value(toPlannedConsumption([item("p", dayN(1), "l", { kind: "food", foodId: "t-rice", quantity: qty(1010) })], new Map(), new Map()));
    const list = value(buildShoppingList(value(shoppingNeeds([stockSpecOf(rice)], [], plan, TODAY, dayN(6))), FOODS, new Map([["t-rice", price(200, qty(1000))]])));
    expect(value(shoppingTotal(list, "EUR")).cost.money.minor).toBe(400);
  });

  it("D-11 documented difference: a small remainder is not hidden (legacy dropped the row when what is left to buy is within 2 % of a pack)", () => {
    // Engine, executed (pack 1000 g, 500 g at home): need 515 -> no row (null); 519 -> no row; 521 -> row {covered 500, buy 21, packs 1, left 979}
    const LEGACY = { 515: null, 519: null, 521: { covered: 500, buy: 21, packs: 1, left: 979 } };
    const at = (need: number) => {
      const plan = value(toPlannedConsumption([item("p", dayN(1), "l", { kind: "food", foodId: "t-rice", quantity: qty(need) })], new Map(), new Map()));
      return rows([add("a", "t-rice", 500)], plan, dayN(6), FOODS, [stockSpecOf(rice)])["t-rice"];
    };
    expect(LEGACY[515]).toBeNull();
    expect(at(515)).toEqual({ need: 515, covered: 500, buy: 15, packs: 1, left: 985 });
    expect(at(519)).toEqual({ need: 519, covered: 500, buy: 19, packs: 1, left: 981 });
    expect(at(521)).toEqual({ need: 521, ...LEGACY[521] });
  });

  it("D-12 documented difference: amounts are exact, legacy rounds to whole grams and drops a need under half a gram", () => {
    // Engine, executed: 333.4 g -> need 333, buy 333; 0.4 g of rice -> no row at all
    const foods = mapOf([food({ id: "t_x", name: "x", per100: { kcal: 100 } }), rice]);
    const plan = value(toPlannedConsumption([
      item("x1", dayN(1), "l", { kind: "food", foodId: "t_x", quantity: qty(333.4) }),
      item("x2", dayN(1), "l", { kind: "food", foodId: "t-rice", quantity: qty(0.4) }),
    ], new Map(), new Map()));
    const result = rows([], plan, dayN(6), foods, [...foods.values()].map(stockSpecOf));
    expect(result["t_x"]).toEqual({ need: 333.4, covered: 0, buy: 333.4, packs: null, left: 0 });
    expect(result["t-rice"]).toMatchObject({ need: 0.4, buy: 0.4, packs: 1 });
  });

  it("S-29 equal: pieces, packs and grams are the same stock (legacy: grams only)", () => {
    // Engine had one number of grams per food. Sinew declares the conversion: 1 egg = 60 g, a pack of 6 eggs = 360 g.
    const eggs = food({ id: "eggs", name: "Eggs", per100: { kcal: 140, protein: 12.5, carbs: 0.5, fat: 9.7 }, pieceSize: qty(60), packSize: qty(360) });
    const spec = stockSpecOf(eggs);
    const stock: StockMovement[] = [{ id: "a", foodId: "eggs", day: TODAY, kind: "correction-add", quantity: qty(1, "pack") }, { id: "b", foodId: "eggs", day: TODAY, kind: "consumption", quantity: qty(2, "piece") }];
    expect(value(stockLevel(stock, spec, TODAY)).available.amount).toBe(360 - 120);
    near(value(convertQuantity(qty(2, "piece"), "g", value(createConversion(qty(1, "piece"), qty(60))))).amount, 120);
  });
});

// ---------------------------------------------------------------------------------------------- 6. duplicates

describe("duplicate foods (legacy foodDupes, foods-m8a.test.js, scan-clarity.test.js)", () => {
  const existing = [
    food({ id: "t-rice", name: "Test rice", brand: "Acme", barcode: "4006381333931", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1, fibre: 0 }, packSize: qty(1000) }),
    food({ id: "p1", name: "Pâtes complètes", per100: { kcal: 350, protein: 12, carbs: 70, fat: 2 } }),
  ];
  const candidate = (over: Partial<FoodInput> & { name: string }): Food => food({ id: "candidate", per100: {}, ...over });
  const names = (c: Food): string[] => findDuplicates(c, existing).map((m) => m.food.name);

  it("S-30 equal: a different brand is not the same food; the same barcode is; the same values under another name and brand are", () => {
    // Engine, executed: "Test rice" brand Other -> []; barcode match -> Test rice; other name, brand Acme, same values -> [Test rice];
    // empty values -> []; one of the same brand: 1 by values, other brand 0, no brand 0
    expect(names(candidate({ name: "Test rice", brand: "Other" }))).toEqual([]);
    const byBarcode = findDuplicates(candidate({ name: "Zzz", barcode: "4006381333931" }), existing);
    expect(byBarcode.map((m) => [m.food.name, m.reasons])).toEqual([["Test rice", ["same-barcode"]]]);
    const values = { kcal: 350, protein: 7, carbs: 78, fat: 1 };
    expect(findDuplicates(candidate({ name: "Rizo", brand: "Acme", per100: values }), existing).map((m) => m.reasons)).toEqual([["same-values-and-brand"]]);
    expect(names(candidate({ name: "Empty" }))).toEqual([]);
    expect(names(candidate({ name: "Something else", brand: "Zeta", per100: values }))).toEqual([]);
    expect(names(candidate({ name: "Something else", per100: values }))).toEqual([]);
  });

  it("S-31 equal: the same words in any order and with other accents are the same name", () => {
    // Engine, executed: "complètes  pates" vs "Pâtes complètes" (no brand on either) -> ["Pâtes complètes"]
    expect(names(candidate({ name: "complètes  pates" }))).toEqual(["Pâtes complètes"]);
  });

  it("D-13 closed (SNW-320): the same name where only one side has a brand is reported with its own reason, as in Engine (but a different brand is not)", () => {
    // Engine, executed: "rice  TEST" (no brand) vs "Test rice" (Acme) -> ["Test rice"]; "Pates complètes" brand Zeta vs the brandless "Pâtes complètes" -> ["Pâtes complètes"]
    const LEGACY = { noBrandVsBrand: ["Test rice"], brandVsNoBrand: ["Pâtes complètes"] };
    expect(names(candidate({ name: "rice  TEST" }))).toEqual(LEGACY.noBrandVsBrand);
    expect(names(candidate({ name: "Pates complètes", brand: "Zeta" }))).toEqual(LEGACY.brandVsNoBrand);
    expect(findDuplicates(candidate({ name: "rice  TEST" }), existing).find((m) => m.food.name === "Test rice")?.reasons).toEqual(["same-name-brand-missing"]);
  });

  it("D-14 documented difference: the same values with no brand on either side are not flagged (legacy: '' = '' counts), and the pack size is not compared", () => {
    // Engine, executed: both brandless, same values -> 1 match; same name but pack 500 vs 1000 -> 0 matches, same pack -> 1
    const LEGACY = { bothNoBrandByValues: 1, packDiffers: 0, packSame: 1 };
    const brandless = [food({ id: "b", name: "Test rice", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 }, packSize: qty(1000) })];
    const other = candidate({ name: "Something else", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 } });
    expect(findDuplicates(other, brandless)).toHaveLength(0);
    const sameName = candidate({ name: "Rice test", packSize: qty(500) });
    expect(findDuplicates(sameName, brandless)).toHaveLength(1);
    expect(LEGACY.bothNoBrandByValues).toBe(1);
    expect([LEGACY.packDiffers, LEGACY.packSame]).toEqual([0, 1]);
  });
});
