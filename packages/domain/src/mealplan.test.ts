import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, isMonday, type IsoDate } from "./calendar";
import { createFood, type Food } from "./food";
import { consumptionMovement } from "./ledger";
import {
  clearDay,
  clearMeal,
  clearRange,
  compareToTargets,
  targetDeltas,
  moveMealDay,
  swapMealDays,
  copyDay,
  createPlanItem,
  dayTotals,
  moveItem,
  planItemCost,
  planItemNutrients,
  repeatWeek,
  swapMeals,
  swapSlots,
  toPlannedConsumption,
  weekTotals,
  type PlanItem,
  type PlanRef,
} from "./mealplan";
import { createPlanRef } from "./mealplan";
import { createMoney, createPrice, type Price } from "./money";
import { projectFood, shoppingNeeds } from "./projection";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, type Recipe } from "./recipe";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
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

// Per 100 g. Chicken has NO salt value: unknown, not zero.
const rice = value(createFood({ id: "rice", name: "Rice", basis: "g", source: "user", per100: { kcal: 360, protein: 8, carbs: 80, fat: 1, fibre: 2, salt: 0.01 } }));
const chicken = value(createFood({ id: "chicken", name: "Chicken", basis: "g", source: "user", per100: { kcal: 120, protein: 22, carbs: 0, fat: 3, fibre: 0 } }));
const oil = value(createFood({ id: "oil", name: "Oil", basis: "g", source: "user", per100: { kcal: 880, protein: 0, carbs: 0, fat: 98 } }));
const foods: ReadonlyMap<string, Food> = new Map([rice, chicken, oil].map((f) => [f.id, f]));

// Pilaf, 2 servings: 150 g rice + 200 g chicken.
const pilaf = value(createRecipe({ id: "pilaf", name: "Pilaf", servings: 2, ingredients: [{ foodId: "rice", quantity: qty(150) }, { foodId: "chicken", quantity: qty(200) }] }));
const recipes: ReadonlyMap<string, Recipe> = new Map([[pilaf.id, pilaf]]);

const price = (cents: number, perKg = true): Price =>
  value(createPrice(value(createMoney(cents, "EUR")), qty(perKg ? 1 : 100, perKg ? "kg" : "g"), "user", day("2026-10-01"), true));
// Rice 2.00 EUR/kg, chicken 10.00 EUR/kg.
const prices: ReadonlyMap<string, Price> = new Map([["rice", price(200)], ["chicken", price(1000)]]);

const d1 = day("2026-10-26"); // Monday
const d2 = day("2026-10-27");
const food = (id: string, d: IsoDate, slot: string, foodId: string, grams: number, locked?: boolean): PlanItem =>
  value(createPlanItem({ id, day: d, slot, ref: { kind: "food", foodId, quantity: qty(grams) }, ...(locked === undefined ? {} : { locked }) }));
const meal = (id: string, d: IsoDate, slot: string, servings: number, locked?: boolean): PlanItem =>
  value(createPlanItem({ id, day: d, slot, ref: { kind: "recipe", recipeId: "pilaf", servings }, ...(locked === undefined ? {} : { locked }) }));

describe("createPlanItem", () => {
  const ref: PlanRef = { kind: "food", foodId: "rice", quantity: qty(100) };
  it("accepts a valid entry and trims the slot", () => {
    const item = value(createPlanItem({ id: "a", day: d1, slot: " lunch ", ref }));
    expect(item.slot).toBe("lunch");
    expect("locked" in item).toBe(false);
  });
  it("rejects empty id, empty slot, bad day", () => {
    expect(createPlanItem({ id: " ", day: d1, slot: "lunch", ref })).toEqual({ ok: false, error: "invalid-id" });
    expect(createPlanItem({ id: "a", day: d1, slot: "", ref })).toEqual({ ok: false, error: "invalid-slot" });
    expect(createPlanItem({ id: "a", day: "2026-02-30" as IsoDate, slot: "lunch", ref })).toEqual({ ok: false, error: "invalid-day" });
  });
  it("rejects zero quantity and non-positive or non-finite servings", () => {
    const zero = createPlanItem({ id: "a", day: d1, slot: "lunch", ref: { kind: "food", foodId: "rice", quantity: qty(0) } });
    expect(zero).toEqual({ ok: false, error: "invalid-quantity" });
    for (const servings of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = createPlanItem({ id: "a", day: d1, slot: "lunch", ref: { kind: "recipe", recipeId: "pilaf", servings } });
      expect(r).toEqual({ ok: false, error: "invalid-servings" });
    }
  });
  it("accepts fractional servings", () => {
    expect(createPlanItem({ id: "a", day: d1, slot: "lunch", ref: { kind: "recipe", recipeId: "pilaf", servings: 0.5 } }).ok).toBe(true);
  });
});

describe("recipe share cost is rounded once, on the exact fraction (audit M1)", () => {
  it("7 of 10 servings of a 0.45 EUR recipe cost 31.5 cents: 32", () => {
    const soup = value(createRecipe({ id: "soup", name: "Soup", servings: 10, ingredients: [{ foodId: "rice", quantity: qty(225) }] }));
    const item = value(createPlanItem({ id: "s", day: d1, slot: "lunch", ref: { kind: "recipe", recipeId: "soup", servings: 7 } }));
    expect(value(planItemCost(item, foods, new Map([[soup.id, soup]]), prices)).cost?.money.minor).toBe(32);
  });
});

describe("a day worked out by hand: 200 g rice + 1 of 2 servings of pilaf", () => {
  // Rice 200 g: kcal 720, protein 16, carbs 160, fat 2, fibre 4, salt 0.02.
  // Pilaf whole: rice 150 g (540 kcal, 12 P, 120 C, 1.5 F, 3 fibre, 0.015 salt) + chicken 200 g (240 kcal, 44 P, 0 C, 6 F, 0 fibre, salt UNKNOWN)
  //   = 780 kcal, 56 P, 120 C, 7.5 F, 3 fibre, salt unknown. One serving of two = half: 390 kcal, 28 P, 60 C, 3.75 F, 1.5 fibre, salt unknown.
  // Day: kcal 1110, protein 44, carbs 220, fat 5.75, fibre 5.5. Salt is known for the rice (0.02) and for the pilaf's rice (150 g / 2 = 75 g: 0.0075),
  // unknown for the pilaf's chicken (100 g, 120 kcal): total 0.0275, a lower bound with coverage (720 + 270) / 1110.
  const items = deepFreeze([food("a", d1, "lunch", "rice", 200), meal("b", d1, "dinner", 1)]);
  const totals = value(dayTotals(items, d1, foods, recipes));

  it("sums nutrients", () => {
    expect(totals.items).toBe(2);
    expect(totals.nutrients.kcal.total).toBeCloseTo(1110, 9);
    expect(totals.nutrients.protein.total).toBeCloseTo(44, 9);
    expect(totals.nutrients.carbs.total).toBeCloseTo(220, 9);
    expect(totals.nutrients.fat.total).toBeCloseTo(5.75, 9);
    expect(totals.nutrients.fibre.total).toBeCloseTo(5.5, 9);
    expect(totals.nutrients.kcal.coverage).toBe(1);
  });

  it("a nutrient missing in one ingredient makes the entry on its own unknown and only lowers the day's coverage; it is not zero", () => {
    const b = items[1];
    if (b === undefined) throw new Error("fixture");
    expect(value(planItemNutrients(b, foods, recipes)).salt).toBeNull();
    expect(totals.nutrients.salt.total).toBeCloseTo(0.0275, 9);
    expect(totals.nutrients.salt.coverage).toBeCloseTo(990 / 1110, 9);
  });

  it("without prices there is no cost and the cost is not called partial", () => {
    expect(totals.cost).toBeNull();
    expect(totals.partialCost).toBe(false);
  });

  it("with prices: rice 200 g = 40 cents, pilaf = (150 g rice 30 + 200 g chicken 200) / 2 = 115 cents, day = 155", () => {
    const priced = value(dayTotals(items, d1, foods, recipes, prices));
    expect(priced.cost?.money.minor).toBe(155);
    expect(priced.cost?.estimated).toBe(false);
    expect(priced.partialCost).toBe(false);
  });

  it("an unpriced ingredient is listed, never free: chicken without price gives 40 + 30 / 2 = 55 and partial", () => {
    const onlyRice: ReadonlyMap<string, Price> = new Map([["rice", price(200)]]);
    const b = items[1];
    if (b === undefined) throw new Error("fixture");
    expect(value(planItemCost(b, foods, recipes, onlyRice))).toMatchObject({ missingPrice: ["chicken"] });
    const priced = value(dayTotals(items, d1, foods, recipes, onlyRice));
    expect(priced.cost?.money.minor).toBe(55);
    expect(priced.partialCost).toBe(true);
  });

  it("an item with no price at all has cost null and the food in missingPrice", () => {
    const a = food("x", d1, "lunch", "oil", 10);
    expect(value(planItemCost(a, foods, recipes, prices))).toEqual({ cost: null, missingPrice: ["oil"] });
    expect(value(dayTotals([a], d1, foods, recipes, prices))).toMatchObject({ cost: null, partialCost: true });
  });

  it("only counts the requested day", () => {
    expect(value(dayTotals(items, d2, foods, recipes)).items).toBe(0);
  });

  it("reports unknown food and recipe", () => {
    expect(planItemNutrients(food("z", d1, "x", "nope", 1), foods, recipes)).toEqual({ ok: false, error: "unknown-food" });
    const ghost = value(createPlanItem({ id: "g", day: d1, slot: "x", ref: { kind: "recipe", recipeId: "ghost", servings: 1 } }));
    expect(planItemNutrients(ghost, foods, recipes)).toEqual({ ok: false, error: "unknown-recipe" });
    expect(planItemCost(ghost, foods, recipes, prices)).toEqual({ ok: false, error: "unknown-recipe" });
  });

  it("fractional servings scale: 0.5 serving of pilaf = a quarter of the whole = 195 kcal", () => {
    expect(value(planItemNutrients(meal("h", d1, "x", 0.5), foods, recipes)).kcal).toBeCloseTo(195, 9);
  });
});

describe("weekTotals", () => {
  const items = [food("a", d1, "lunch", "rice", 100), food("b", day("2026-11-01"), "lunch", "rice", 100), food("c", day("2026-11-02"), "lunch", "rice", 100)];
  it("covers Monday to Sunday and leaves out the next Monday", () => {
    // 2 x 100 g rice = 720 kcal; the Monday after (2 Nov) is out.
    const week = value(weekTotals(items, d1, foods, recipes));
    expect(week.days.map((d) => d.day)).toEqual(["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"]);
    expect(week.days.map((d) => d.items)).toEqual([1, 0, 0, 0, 0, 0, 1]);
    expect(week.total.items).toBe(2);
    expect(week.total.nutrients.kcal.total).toBeCloseTo(720, 9);
  });
  it("needs a Monday", () => {
    expect(weekTotals(items, d2, foods, recipes)).toEqual({ ok: false, error: "not-monday" });
  });
  it("an empty week is complete and costs nothing", () => {
    const week = value(weekTotals([], d1, foods, recipes, prices));
    expect(week.total).toMatchObject({ items: 0, cost: null, partialCost: false });
    expect(week.total.nutrients.kcal).toEqual({ total: 0, coverage: 1 });
  });
});

describe("compareToTargets", () => {
  const items = [food("a", d1, "lunch", "rice", 200), meal("b", d1, "dinner", 1)];
  const totals = value(dayTotals(items, d1, foods, recipes)).nutrients; // kcal 1110, protein 44, fat 5.75, salt 0.0275 (coverage 0.8919)
  const options = { tolerance: 0.1, minimumCoverage: 0.9 };

  it("under / ok / over, with tolerance only above max", () => {
    const r = compareToTargets(totals, { kcal: { min: 1000, max: 1200 }, protein: { min: 50 }, fat: { max: 5 } }, options);
    expect(r).toEqual({ kcal: "ok", protein: "under", fat: "over" }); // fat 5.75 > 5 * 1.1 = 5.5
    expect(compareToTargets(totals, { fat: { max: 5 } }, { tolerance: 0.2, minimumCoverage: 0.8 })).toEqual({ fat: "ok" }); // 5.75 <= 6
  });
  it("a poorly covered nutrient is unknown, never ok or over", () => {
    expect(compareToTargets(totals, { salt: { max: 0.01 } }, options)).toEqual({ salt: "unknown" });
    expect(compareToTargets(totals, { salt: { max: 0.01 } }, { tolerance: 0.1, minimumCoverage: 0.5 })).toEqual({ salt: "over" }); // 0.0275 > 0.011
  });
  it("only the nutrients with a target are reported", () => {
    expect(Object.keys(compareToTargets(totals, { carbs: { min: 100 } }, options))).toEqual(["carbs"]);
  });
});

describe("operations never mutate their input", () => {
  const items = deepFreeze([
    food("a", d1, "breakfast", "rice", 50),
    food("b", d1, "lunch", "chicken", 150, true),
    meal("c", d1, "dinner", 1),
    food("d", d2, "lunch", "oil", 10),
  ]);

  it("copyDay: copies in order with the ids given, unlocked, leaving the originals", () => {
    const out = value(copyDay(items, d1, day("2026-10-28"), ["n1", "n2", "n3", "extra"]));
    expect(out).toHaveLength(7);
    expect(out.slice(4).map((i) => [i.id, i.day, i.slot, i.locked])).toEqual([
      ["n1", "2026-10-28", "breakfast", undefined],
      ["n2", "2026-10-28", "lunch", undefined],
      ["n3", "2026-10-28", "dinner", undefined],
    ]);
  });
  it("copyDay: errors for too few ids, reused ids, same day", () => {
    expect(copyDay(items, d1, day("2026-10-28"), ["n1", "n2"])).toEqual({ ok: false, error: "missing-ids" });
    expect(copyDay(items, d1, day("2026-10-28"), ["n1", "n2", "a"])).toEqual({ ok: false, error: "duplicate-id" });
    expect(copyDay(items, d1, day("2026-10-28"), ["n1", "n1", "n3"])).toEqual({ ok: false, error: "duplicate-id" });
    expect(copyDay(items, d1, d1, ["n1", "n2", "n3"])).toEqual({ ok: false, error: "same-day" });
  });
  it("moveItem moves an unlocked item and fails on a locked or unknown one", () => {
    const moved = value(moveItem(items, "a", d2, "dinner"));
    expect(moved.find((i) => i.id === "a")).toMatchObject({ day: d2, slot: "dinner" });
    expect(moved.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(moveItem(items, "b", d2, "dinner")).toEqual({ ok: false, error: "locked" });
    expect(moveItem(items, "zzz", d2, "dinner")).toEqual({ ok: false, error: "unknown-item" });
  });
  it("swapSlots exchanges two meals; locked items block it", () => {
    const swapped = value(swapSlots(items, d1, "breakfast", "dinner"));
    expect(swapped.map((i) => i.slot)).toEqual(["dinner", "lunch", "breakfast", "lunch"]);
    expect(swapSlots(items, d1, "breakfast", "lunch")).toEqual({ ok: false, error: "locked" });
  });
  it("clearDay and clearRange keep locked items", () => {
    expect(clearDay(items, d1).map((i) => i.id)).toEqual(["b", "d"]);
    expect(clearRange(items, d1, d2).map((i) => i.id)).toEqual(["b"]);
    expect(clearRange(items, d2, d2).map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(clearRange(items, d2, d1)).toEqual([...items]);
  });
  it("clearMeal removes the unlocked, unprotected items of one meal and reports what stayed", () => {
    const meal = { day: d1, slot: "breakfast" };
    expect(clearMeal(items, meal).kept).toEqual([]);
    expect(clearMeal(items, meal).items.map((i) => i.id)).toEqual(["b", "c", "d"]);
    // a locked item stays, and is reported
    const lunch = clearMeal(items, { day: d1, slot: "lunch" });
    expect(lunch.items.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(lunch.kept.map((i) => i.id)).toEqual(["b"]);
    // a protected id (eaten) stays too, and the other days and meals are untouched
    const protectedOne = clearMeal(items, meal, new Set(["a"]));
    expect(protectedOne.items).toEqual([...items]);
    expect(protectedOne.kept.map((i) => i.id)).toEqual(["a"]);
    expect(clearMeal(items, { day: d1, slot: "none" }).items).toEqual([...items]);
  });
  it("clearDay can protect ids and keeps the old behaviour without them", () => {
    expect(clearDay(items, d1, new Set(["a"])).map((i) => i.id)).toEqual(["a", "b", "d"]);
    expect(clearDay(items, d1).map((i) => i.id)).toEqual(["b", "d"]);
  });
  it("repeatWeek copies weekday by weekday onto the other week", () => {
    const out = value(repeatWeek(items, d1, day("2026-11-09"), ["w1", "w2", "w3", "w4"]));
    expect(out.slice(4).map((i) => [i.id, i.day, i.slot])).toEqual([
      ["w1", "2026-11-09", "breakfast"],
      ["w2", "2026-11-09", "lunch"],
      ["w3", "2026-11-09", "dinner"],
      ["w4", "2026-11-10", "lunch"],
    ]);
    expect(repeatWeek(items, d2, day("2026-11-09"), [])).toEqual({ ok: false, error: "not-monday" });
    expect(repeatWeek(items, d1, d1, [])).toEqual({ ok: false, error: "same-week" });
    expect(repeatWeek(items, d1, day("2026-11-09"), ["w1"])).toEqual({ ok: false, error: "missing-ids" });
  });
  it("repeatWeek takes only the source week, also when the plan holds other weeks", () => {
    const mixed = [...items, food("e", day("2026-11-02"), "lunch", "rice", 1)];
    const out = value(repeatWeek(mixed, d1, day("2026-11-16"), ["w1", "w2", "w3", "w4"]));
    expect(out).toHaveLength(mixed.length + 4);
  });
});

describe("properties", () => {
  const foodIds = ["rice", "chicken", "oil"] as const;
  const slots = ["breakfast", "lunch", "dinner", "snack"] as const;
  const specs = fc.array(
    fc.record({
      foodId: fc.constantFrom(...foodIds),
      grams: fc.integer({ min: 1, max: 1000 }),
      slot: fc.constantFrom(...slots),
      locked: fc.boolean(),
    }),
    { maxLength: 12 },
  );
  const build = (list: readonly { foodId: string; grams: number; slot: string; locked: boolean }[], d: IsoDate): PlanItem[] =>
    list.map((s, i) => food(`i${i}`, d, s.slot, s.foodId, s.grams, s.locked));

  it("copyDay keeps the totals of the day (nutrients, cost, count)", () => {
    fc.assert(fc.property(specs, (list) => {
      const items = deepFreeze(build(list, d1));
      const target = day("2026-10-30");
      const out = value(copyDay(items, d1, target, items.map((_, i) => `c${i}`)));
      const from = value(dayTotals(out, d1, foods, recipes, prices));
      const to = value(dayTotals(out, target, foods, recipes, prices));
      expect(to.nutrients).toEqual(from.nutrients);
      expect(to.cost).toEqual(from.cost);
      expect(to.items).toBe(from.items);
    }));
  });

  it("swapSlots twice is the identity", () => {
    fc.assert(fc.property(specs.map((l) => l.map((s) => ({ ...s, locked: false }))), fc.constantFrom(...slots), fc.constantFrom(...slots), (list, a, b) => {
      const items = deepFreeze(build(list, d1));
      const once = value(swapSlots(items, d1, a, b));
      const twice = value(swapSlots(once, d1, a, b));
      expect(twice).toEqual(items);
    }));
  });

  it("clearDay leaves exactly the locked items of that day", () => {
    fc.assert(fc.property(specs, (list) => {
      const items = deepFreeze(build(list, d1));
      const left = clearDay(items, d1);
      expect(left.map((i) => i.id)).toEqual(items.filter((i) => i.locked === true).map((i) => i.id));
    }));
  });

  it("toPlannedConsumption: per food, the quantities equal the ingredients scaled by servings", () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 0.25, max: 6, noNaN: true }), { maxLength: 6 }), (servingList) => {
      const items = servingList.map((s, i) => meal(`m${i}`, d1, "dinner", s));
      const planned = value(toPlannedConsumption(deepFreeze(items), recipes, new Map()));
      const sumOf = (foodId: string): number => planned.filter((p) => p.foodId === foodId).reduce((s, p) => s + p.quantity.amount, 0);
      const servings = servingList.reduce((s, x) => s + x, 0);
      expect(sumOf("rice")).toBeCloseTo((150 * servings) / 2, 6);
      expect(sumOf("chicken")).toBeCloseTo((200 * servings) / 2, 6);
    }));
  });
});

describe("toPlannedConsumption", () => {
  const items = [food("p1", d1, "lunch", "rice", 200), meal("p2", day("2026-10-27"), "dinner", 1)];

  it("one entry per ingredient, deterministic ids, scaled quantities, fulfilledBy from the map", () => {
    // Pilaf, 1 of 2 servings: rice 75 g, chicken 100 g.
    const planned = value(toPlannedConsumption(deepFreeze(items), recipes, new Map([["p2", "mov-9"]])));
    expect(planned.map((p) => [p.id, p.foodId, p.day, p.quantity.amount, p.quantity.unit, p.fulfilledBy])).toEqual([
      ["p1:rice", "rice", "2026-10-26", 200, "g", undefined],
      ["p2:rice", "rice", "2026-10-27", 75, "g", "mov-9"],
      ["p2:chicken", "chicken", "2026-10-27", 100, "g", "mov-9"],
    ]);
    expect("fulfilledBy" in (planned[0] ?? {})).toBe(false);
  });

  it("an unknown recipe is an error, not a silent gap", () => {
    const ghost = value(createPlanItem({ id: "g", day: d1, slot: "x", ref: { kind: "recipe", recipeId: "ghost", servings: 1 } }));
    expect(toPlannedConsumption([ghost], recipes, new Map())).toEqual({ ok: false, error: "unknown-recipe" });
  });

  // Rice: 300 g bought on the 26th; 200 g eaten on the 27th (movement m1) -> 100 g at home on the 27th.
  // Plan: p1 200 g rice on the 27th (fulfilled by m1: no longer reserves), pilaf 1 serving on the 28th (rice 75),
  // pilaf 2 servings on the 29th (rice 150, chicken 200). Rice: planned 225 = covered 100 (75 + 25) + to buy 125.
  const plan = [
    food("p1", day("2026-10-27"), "lunch", "rice", 200),
    meal("p2", day("2026-10-28"), "dinner", 1),
    meal("p3", day("2026-10-29"), "dinner", 2),
  ];
  const ledger = [
    { id: "b1", foodId: "rice", day: day("2026-10-26"), kind: "purchase" as const, quantity: qty(300) },
    consumptionMovement("m1", "rice", day("2026-10-27"), qty(200)),
  ];
  const planned = value(toPlannedConsumption(plan, recipes, new Map([["p1", "m1"]])));
  const today = day("2026-10-27");
  const until = day("2026-11-02");

  it("works with projectFood: the eaten entry stops reserving", () => {
    const r = value(projectFood({ foodId: "rice", baseUnit: "g" }, ledger, planned, today, until));
    expect(r.startStock.amount).toBe(100);
    expect(r.days.map((d) => [d.day, d.planned.amount, d.covered.amount, d.toBuy.amount, d.stockAfter.amount])).toEqual([
      ["2026-10-28", 75, 75, 0, 25],
      ["2026-10-29", 150, 25, 125, 0],
    ]);
    expect([r.planned.amount, r.covered.amount, r.toBuy.amount]).toEqual([225, 100, 125]);
    expect(r.firstShortfall).toBe("2026-10-29");
  });

  it("works with shoppingNeeds: chicken 100 + 200 = 300 g to buy, rice 125 g, sorted by food", () => {
    const needs = value(shoppingNeeds([{ foodId: "rice", baseUnit: "g" }, { foodId: "chicken", baseUnit: "g" }], ledger, planned, today, until));
    expect(needs.map((n) => [n.foodId, n.toBuy.amount])).toEqual([["chicken", 300], ["rice", 125]]);
  });
});

describe("targetDeltas", () => {
  const items = [food("a", d1, "lunch", "rice", 200), meal("b", d1, "dinner", 1)];
  const totals = value(dayTotals(items, d1, foods, recipes)).nutrients; // kcal 1110, protein 44, fat 5.75
  const options = { tolerance: 0.1, minimumCoverage: 0.9 };

  it("says how much over a maximum, how much under a minimum, and 0 inside", () => {
    const r = targetDeltas(totals, { kcal: { min: 1000, max: 1200 }, protein: { min: 50 }, fat: { max: 5 } }, options);
    expect(r.kcal).toEqual({ status: "ok", amount: 0, percent: 0 });
    expect(r.protein?.status).toBe("under");
    expect(r.protein?.amount).toBeCloseTo(-6, 9);
    expect(r.protein?.percent).toBeCloseTo(-6 / 50, 9);
    expect(r.fat?.status).toBe("over");
    expect(r.fat?.amount).toBeCloseTo(0.75, 9);
    expect(r.fat?.percent).toBeCloseTo(0.15, 9);
  });
  it("agrees with compareToTargets on every verdict", () => {
    const targets = { kcal: { max: 1000 }, protein: { min: 50 }, fat: { max: 5 }, salt: { max: 0.01 } };
    const verdicts = compareToTargets(totals, targets, options);
    const deltas = targetDeltas(totals, targets, options);
    for (const key of Object.keys(verdicts) as (keyof typeof verdicts)[]) expect(deltas[key]?.status).toBe(verdicts[key]);
  });
  it("an unknown nutrient has no amount: missing data is not a good or a bad day", () => {
    expect(targetDeltas(totals, { salt: { max: 0.01 } }, options)).toEqual({ salt: { status: "unknown", amount: null, percent: null } });
  });
  it("above the maximum but inside the tolerance still shows the excess while the verdict stays ok", () => {
    const r = targetDeltas(totals, { fat: { max: 5 } }, { tolerance: 0.2, minimumCoverage: 0.8 });
    expect(r.fat?.status).toBe("ok");
    expect(r.fat?.amount).toBeCloseTo(0.75, 9);
  });
});

describe("moveMealDay and swapMealDays", () => {
  const d2x = d2;
  const plan = [food("a", d1, "lunch", "rice", 200), food("b", d1, "dinner", "rice", 100), food("c", d2x, "lunch", "rice", 50)];
  const slotsOn = (items: readonly { day: string; slot: string; id: string }[], d: string): string[] => items.filter((i) => i.day === d).map((i) => i.id).sort();

  it("moveMealDay moves a whole day onto another keeping slots and the other day's items", () => {
    const r = value(moveMealDay(plan, d1, d2x));
    expect(slotsOn(r, d1)).toEqual([]);
    expect(slotsOn(r, d2x)).toEqual(["a", "b", "c"]);
    expect(r.find((i) => i.id === "a")?.slot).toBe("lunch");
    expect(plan.find((i) => i.id === "a")?.day).toBe(d1); // the input is untouched
  });
  it("moveMealDay leaves locked items where they are", () => {
    const locked = [{ ...plan[0]!, locked: true as const }, ...plan.slice(1)];
    const r = value(moveMealDay(locked, d1, d2x));
    expect(slotsOn(r, d1)).toEqual(["a"]);
    expect(slotsOn(r, d2x)).toEqual(["b", "c"]);
  });
  it("swapMealDays exchanges two days and refuses when anything is locked", () => {
    const r = value(swapMealDays(plan, d1, d2x));
    expect(slotsOn(r, d1)).toEqual(["c"]);
    expect(slotsOn(r, d2x)).toEqual(["a", "b"]);
    const locked = [{ ...plan[2]!, locked: true as const }, ...plan.slice(0, 2)];
    expect(swapMealDays(locked, d1, d2x)).toEqual({ ok: false, error: "locked" });
  });
  it("refuses the same day and swapping twice gives back the plan", () => {
    expect(moveMealDay(plan, d1, d1)).toEqual({ ok: false, error: "same-day" });
    expect(swapMealDays(plan, d1, d1)).toEqual({ ok: false, error: "same-day" });
    expect(value(swapMealDays(value(swapMealDays(plan, d1, d2x)), d1, d2x))).toEqual(plan);
  });
});

describe("createPlanRef and isMonday (shared with the week templates)", () => {
  it("accepts a food and a recipe and freezes them", () => {
    const f = value(createPlanRef({ kind: "food", foodId: "rice", quantity: qty(100) }));
    const r = value(createPlanRef({ kind: "recipe", recipeId: "pilaf", servings: 1 }));
    expect(Object.isFrozen(f) && Object.isFrozen(r)).toBe(true);
  });

  it.each([
    [{ kind: "food", foodId: " ", quantity: qty(1) }, "invalid-ref"],
    [{ kind: "food", foodId: "rice", quantity: qty(0) }, "invalid-quantity"],
    [{ kind: "recipe", recipeId: "", servings: 1 }, "invalid-ref"],
    [{ kind: "recipe", recipeId: "pilaf", servings: Number.NaN }, "invalid-servings"],
    [{ kind: "drink" } as never, "invalid-ref"],
  ] as const)("refuses %j", (ref, error) => {
    expect(createPlanRef(ref)).toEqual({ ok: false, error });
  });

  it("knows Mondays", () => {
    expect(isMonday(day("2026-10-26"))).toBe(true);
    expect(isMonday(day("2026-10-27"))).toBe(false);
    expect(isMonday(day("2026-11-01"))).toBe(false);
  });
});

describe("swapMeals", () => {
  const mk = (id: string, d: IsoDate, slot: string, locked = false): PlanItem =>
    value(createPlanItem({ id, day: d, slot, ref: { kind: "food", foodId: "rice", quantity: qty(100) }, ...(locked ? { locked } : {}) }));
  const mon = day("2026-11-02");
  const thu = day("2026-11-05");
  const base = [mk("a", mon, "dinner"), mk("b", mon, "dinner"), mk("c", thu, "lunch"), mk("d", mon, "lunch"), mk("e", thu, "dinner")];

  it("exchanges one meal of a day with one meal of another day, any labels, the rest untouched (written by hand)", () => {
    const out = value(swapMeals(base, { day: mon, slot: "dinner" }, { day: thu, slot: "lunch" }));
    expect(out.map((i) => [i.id, i.day, i.slot])).toEqual([
      ["a", thu, "lunch"],
      ["b", thu, "lunch"],
      ["c", mon, "dinner"],
      ["d", mon, "lunch"],
      ["e", thu, "dinner"],
    ]);
    expect(base[0]).toMatchObject({ day: mon, slot: "dinner" });
  });

  it("works on the same day like swapSlots (second way)", () => {
    const viaMeals = value(swapMeals(base, { day: mon, slot: "dinner" }, { day: mon, slot: "lunch" }));
    expect(viaMeals).toEqual(value(swapSlots(base, mon, "dinner", "lunch")));
  });

  it("moves a meal into an empty one, and refuses the same meal, a lock and bad input", () => {
    const out = value(swapMeals(base, { day: mon, slot: "dinner" }, { day: thu, slot: "snack" }));
    expect(out.filter((i) => i.slot === "snack").map((i) => [i.id, i.day])).toEqual([["a", thu], ["b", thu]]);
    expect(swapMeals(base, { day: mon, slot: "dinner" }, { day: mon, slot: " dinner " })).toEqual({ ok: false, error: "same-meal" });
    expect(swapMeals([mk("x", mon, "dinner", true)], { day: mon, slot: "dinner" }, { day: thu, slot: "lunch" })).toEqual({ ok: false, error: "locked" });
    expect(swapMeals(base, { day: mon, slot: "" }, { day: thu, slot: "lunch" })).toEqual({ ok: false, error: "invalid-slot" });
  });

  it("twice is the identity and the number of items per place is conserved (property)", () => {
    const places = [mon, thu].flatMap((d) => ["breakfast", "lunch", "dinner"].map((slot) => ({ day: d, slot })));
    fc.assert(fc.property(fc.constantFrom(...places), fc.constantFrom(...places), (a, b) => {
      fc.pre(a.day !== b.day || a.slot !== b.slot);
      const items = deepFreeze([...base]);
      const once = value(swapMeals(items, a, b));
      expect(value(swapMeals(once, b, a))).toEqual(items);
      expect(once.filter((i) => i.day === b.day && i.slot === b.slot).length).toBe(items.filter((i) => i.day === a.day && i.slot === a.slot).length);
      expect(once.map((i) => i.id)).toEqual(items.map((i) => i.id));
    }));
  });
});
