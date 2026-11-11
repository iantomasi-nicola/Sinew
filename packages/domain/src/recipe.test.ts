import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { createFood, type Food } from "./food";
import { createMoney, createPrice, type Currency, type Price, type PriceSource } from "./money";
import { NUTRIENT_KEYS } from "./nutrition";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { createRecipe, recipeCost, recipeNutrients, scaleRecipe, type Recipe } from "./recipe";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const diff = (a: number, b: number): number => (a > b ? a - b : b - a);

// Synthetic foods, per 100 g.
const rice = value(createFood({ id: "rice", name: "Rice", basis: "g", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 }, source: "user" }));
const chicken = value(createFood({ id: "chicken", name: "Chicken", basis: "g", per100: { kcal: 120, protein: 23, fat: 2.6, salt: 0.2 }, source: "user" }));
const egg = value(createFood({ id: "egg", name: "Egg", basis: "g", per100: { kcal: 150, protein: 12.5, fat: 10 }, source: "user", pieceSize: qty(60, "g") }));
const pasta = value(createFood({ id: "pasta", name: "Pasta", basis: "g", per100: { kcal: 360, protein: 12, carbs: 72, fat: 1.5 }, source: "user", packSize: qty(500, "g") }));
const eggNoSize = value(createFood({ id: "egg2", name: "Egg without size", basis: "g", per100: { kcal: 150 }, source: "user" }));
const foods: ReadonlyMap<string, Food> = new Map([rice, chicken, egg, pasta, eggNoSize].map((f) => [f.id, f]));

const ing = (foodId: string, amount: number, unit: Unit) => ({ foodId, quantity: qty(amount, unit) });
function recipe(servings: number, ingredients: ReturnType<typeof ing>[]): Recipe {
  return value(createRecipe({ id: "r1", name: "Test", servings, ingredients }));
}
function price(minor: number, per: Quantity, source: PriceSource = "user", confirmed = true, currency: Currency = "EUR"): Price {
  return value(createPrice(value(createMoney(minor, currency)), per, source, day("2026-01-01"), confirmed));
}

describe("createRecipe", () => {
  const valid = { id: "r", name: "  Bowl ", servings: 2, ingredients: [ing("rice", 100, "g")] };

  it("trims the name and keeps optional fields only when present", () => {
    const r = value(createRecipe({ ...valid, method: "Boil", timeMinutes: 20 }));
    expect(r.name).toBe("Bowl");
    expect(r.method).toBe("Boil");
    expect(r.timeMinutes).toBe(20);
    expect("method" in value(createRecipe(valid))).toBe(false);
  });

  it("rejects invalid input", () => {
    expect(createRecipe({ ...valid, id: " " })).toEqual({ ok: false, error: "invalid-id" });
    expect(createRecipe({ ...valid, name: "  " })).toEqual({ ok: false, error: "invalid-name" });
    for (const servings of [0, -1, 1.5, NaN, Infinity]) {
      expect(createRecipe({ ...valid, servings })).toEqual({ ok: false, error: "invalid-servings" });
    }
    expect(createRecipe({ ...valid, ingredients: [] })).toEqual({ ok: false, error: "no-ingredients" });
    expect(createRecipe({ ...valid, ingredients: [ing("rice", 0, "g")] })).toEqual({ ok: false, error: "invalid-ingredient" });
    expect(createRecipe({ ...valid, ingredients: [ing(" ", 5, "g")] })).toEqual({ ok: false, error: "invalid-ingredient" });
    expect(createRecipe({ ...valid, ingredients: [ing("rice", 1, "g"), ing("rice", 2, "g")] })).toEqual({ ok: false, error: "duplicate-ingredient" });
    for (const timeMinutes of [0, -5, NaN]) {
      expect(createRecipe({ ...valid, timeMinutes })).toEqual({ ok: false, error: "invalid-time" });
    }
  });

  it("keeps the role and the range of servings of the filling only when present, and survives scaling", () => {
    const plain = value(createRecipe(valid));
    expect("role" in plain).toBe(false);
    expect("portion" in plain).toBe(false);
    const r = value(createRecipe({ ...valid, role: "P", portion: { min: 0.5, max: 2 } }));
    expect(r.role).toBe("P");
    expect(r.portion).toEqual({ min: 0.5, max: 2 });
    expect(Object.isFrozen(r.portion)).toBe(true);
    const scaled = value(scaleRecipe(r, 4));
    expect(scaled.role).toBe("P");
    expect(scaled.portion).toEqual({ min: 0.5, max: 2 });
  });

  it("rejects an unknown role and a range that is empty, inverted, not a number or typo-sized", () => {
    expect(createRecipe({ ...valid, role: "Z" as "P" })).toEqual({ ok: false, error: "invalid-role" });
    for (const portion of [{ min: 0, max: 1 }, { min: 2, max: 1 }, { min: Number.NaN, max: 1 }, { min: 1, max: Number.POSITIVE_INFINITY }, { min: 1, max: 200 }]) {
      expect(createRecipe({ ...valid, portion })).toEqual({ ok: false, error: "invalid-portion" });
    }
  });
});

describe("recipeNutrients", () => {
  it("sums by hand: 2 servings, 200 g rice + 100 g chicken", () => {
    const n = value(recipeNutrients(recipe(2, [ing("rice", 200, "g"), ing("chicken", 100, "g")]), foods));
    // kcal: 200 * 3.5 = 700, 100 * 1.2 = 120 -> 820 total, 410 per serving
    expect(n.total.kcal.total).toBeCloseTo(820, 9);
    expect(n.perServing.kcal.total).toBeCloseTo(410, 9);
    // protein: 14 + 23 = 37 -> 18.5; fat: 2 + 2.6 = 4.6 -> 2.3
    expect(n.total.protein.total).toBeCloseTo(37, 9);
    expect(n.perServing.protein.total).toBeCloseTo(18.5, 9);
    expect(n.total.fat.total).toBeCloseTo(4.6, 9);
    expect(n.perServing.fat.total).toBeCloseTo(2.3, 9);
    expect(n.total.kcal.coverage).toBe(1);
  });

  it("keeps unknown salt unknown: only chicken has it, so coverage is 120 / 820", () => {
    const n = value(recipeNutrients(recipe(2, [ing("rice", 200, "g"), ing("chicken", 100, "g")]), foods));
    expect(n.total.salt.total).toBeCloseTo(0.2, 9); // lower bound: 100 g * 0.2 / 100
    expect(n.total.salt.coverage).toBeCloseTo(120 / 820, 9); // 0.1463
    expect(n.perServing.salt.total).toBeCloseTo(0.1, 9);
    expect(n.perServing.salt.coverage).toBeCloseTo(120 / 820, 9);
  });

  it("never turns a datum nobody has into a known one: rice alone has coverage 0 for salt", () => {
    const n = value(recipeNutrients(recipe(1, [ing("rice", 100, "g")]), foods));
    expect(n.total.salt.coverage).toBe(0);
  });

  it("counts pieces through the declared piece size: 2 eggs = 120 g = 180 kcal", () => {
    const n = value(recipeNutrients(recipe(1, [ing("egg", 2, "piece")]), foods));
    expect(n.total.kcal.total).toBeCloseTo(180, 9); // 120 * 1.5
    expect(n.total.protein.total).toBeCloseTo(15, 9); // 120 * 0.125
  });

  it("counts packs through the declared pack size: half a pack = 250 g = 900 kcal", () => {
    const n = value(recipeNutrients(recipe(1, [ing("pasta", 0.5, "pack")]), foods));
    expect(n.total.kcal.total).toBeCloseTo(900, 9); // 250 * 3.6
  });

  it("fails explicitly when a conversion is missing", () => {
    expect(recipeNutrients(recipe(1, [ing("egg2", 2, "piece")]), foods)).toEqual({ ok: false, error: "conversion-required" });
    expect(recipeNutrients(recipe(1, [ing("rice", 1, "pack")]), foods)).toEqual({ ok: false, error: "conversion-required" });
  });

  it("fails when a food is not known", () => {
    expect(recipeNutrients(recipe(1, [ing("ghost", 10, "g")]), foods)).toEqual({ ok: false, error: "unknown-food" });
  });
});

describe("scaleRecipe", () => {
  it("scales quantities and servings by hand: 2 -> 6 servings multiplies by 3", () => {
    const scaled = value(scaleRecipe(recipe(2, [ing("rice", 200, "g"), ing("egg", 2, "piece")]), 6));
    expect(scaled.servings).toBe(6);
    expect(scaled.ingredients.map((i) => i.quantity.amount)).toEqual([600, 6]);
    expect(scaled.ingredients.map((i) => i.quantity.unit)).toEqual(["g", "piece"]);
  });

  it("rejects non-integer or non-positive servings", () => {
    for (const s of [0, 1.5, -2]) expect(scaleRecipe(recipe(2, [ing("rice", 1, "g")]), s)).toEqual({ ok: false, error: "invalid-servings" });
  });

  it("doubling the servings doubles the totals, keeps coverage and the per-serving values", () => {
    const amounts = fc.double({ min: 1, max: 2000, noNaN: true });
    fc.assert(
      fc.property(amounts, amounts, fc.integer({ min: 1, max: 12 }), (a, b, servings) => {
        const base = recipe(servings, [ing("rice", a, "g"), ing("chicken", b, "g")]);
        const doubled = value(scaleRecipe(base, servings * 2));
        const n1 = value(recipeNutrients(base, foods));
        const n2 = value(recipeNutrients(doubled, foods));
        for (const key of NUTRIENT_KEYS) {
          const tol = 1e-9 * (n1.total[key].total > 1 ? n1.total[key].total : 1);
          expect(diff(n2.total[key].total, 2 * n1.total[key].total)).toBeLessThanOrEqual(tol);
          expect(diff(n2.total[key].coverage, n1.total[key].coverage)).toBeLessThanOrEqual(1e-9);
          expect(diff(n2.perServing[key].total, n1.perServing[key].total)).toBeLessThanOrEqual(tol);
        }
      }),
    );
  });
});

describe("recipeCost", () => {
  const perKg = qty(1, "kg");

  it("sums by hand: rice 2.05 EUR/kg, chicken 10 EUR/kg, 2 servings", () => {
    const r = recipe(2, [ing("rice", 200, "g"), ing("chicken", 100, "g")]);
    const prices = new Map([["rice", price(205, perKg)], ["chicken", price(1000, perKg)]]);
    const c = value(recipeCost(r, foods, prices));
    // rice 0.2 kg * 205 = 41; chicken 0.1 kg * 1000 = 100 -> 141; per serving 70.5 -> 71 (half up)
    expect(c.cost).toEqual({ money: { minor: 141, currency: "EUR" }, estimated: false });
    expect(c.perServing).toEqual({ money: { minor: 71, currency: "EUR" }, estimated: false });
    expect(c.pricedIngredients).toBe(2);
    expect(c.missingPrice).toEqual([]);
    expect(c.partial).toBe(false);
  });

  it("prices only what has a price and lists the rest", () => {
    const r = recipe(2, [ing("rice", 200, "g"), ing("chicken", 100, "g")]);
    const c = value(recipeCost(r, foods, new Map([["rice", price(200, perKg)]])));
    // rice 0.2 kg * 200 = 40 -> 20 per serving; chicken is NOT free
    expect(c.cost?.money.minor).toBe(40);
    expect(c.perServing?.money.minor).toBe(20);
    expect(c.pricedIngredients).toBe(1);
    expect(c.missingPrice).toEqual(["chicken"]);
    expect(c.partial).toBe(true);
  });

  it("has no cost at all when nothing is priced", () => {
    const c = value(recipeCost(recipe(1, [ing("rice", 100, "g")]), foods, new Map()));
    expect(c).toEqual({ cost: null, perServing: null, pricedIngredients: 0, missingPrice: ["rice"], partial: true });
  });

  it("uses piece and pack sizes: 2 eggs at 3 EUR per 10 pieces, 250 g pasta at 1.50 EUR per pack", () => {
    const r = recipe(1, [ing("egg", 2, "piece"), ing("pasta", 250, "g")]);
    const prices = new Map([["egg", price(300, qty(10, "piece"))], ["pasta", price(150, qty(1, "pack"))]]);
    const c = value(recipeCost(r, foods, prices));
    // eggs 2/10 * 300 = 60; pasta 250 g = 0.5 pack * 150 = 75 -> 135
    expect(c.cost?.money.minor).toBe(135);
  });

  it("fails when the quantity cannot be converted to the price reference", () => {
    const r = recipe(1, [ing("egg2", 2, "piece")]);
    expect(recipeCost(r, foods, new Map([["egg2", price(200, perKg)]]))).toEqual({ ok: false, error: "conversion-required" });
  });

  it("propagates the estimated flag from an AI estimate or an unconfirmed price", () => {
    const r = recipe(1, [ing("rice", 200, "g"), ing("chicken", 100, "g")]);
    const ai = new Map([["rice", price(200, perKg)], ["chicken", price(1000, perKg, "ai-estimate", false)]]);
    expect(value(recipeCost(r, foods, ai)).cost?.estimated).toBe(true);
    expect(value(recipeCost(r, foods, ai)).perServing?.estimated).toBe(true);
    const unconfirmed = new Map([["rice", price(200, perKg, "observed", false)]]);
    expect(value(recipeCost(r, foods, unconfirmed)).cost?.estimated).toBe(true);
    const solid = new Map([["rice", price(200, perKg, "observed", true)]]);
    expect(value(recipeCost(r, foods, solid)).cost?.estimated).toBe(false);
  });

  it("refuses to mix currencies", () => {
    const r = recipe(1, [ing("rice", 200, "g"), ing("chicken", 100, "g")]);
    const prices = new Map([["rice", price(200, perKg)], ["chicken", price(1000, perKg, "user", true, "USD")]]);
    expect(recipeCost(r, foods, prices)).toEqual({ ok: false, error: "currency-mismatch" });
  });

  it("fails when a priced ingredient has no food", () => {
    const r = recipe(1, [ing("ghost", 100, "g")]);
    expect(recipeCost(r, foods, new Map([["ghost", price(100, perKg)]]))).toEqual({ ok: false, error: "unknown-food" });
  });
});

describe("immutability", () => {
  it("never mutates frozen inputs and returns frozen results", () => {
    const input = Object.freeze({
      id: "r1",
      name: "Frozen",
      servings: 2,
      ingredients: Object.freeze([Object.freeze(ing("rice", 200, "g")), Object.freeze(ing("chicken", 100, "g"))]),
    });
    const r = value(createRecipe(input));
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.ingredients)).toBe(true);
    expect(Object.isFrozen(r.ingredients[0])).toBe(true);
    const before = JSON.stringify(r);
    const prices = new Map([["rice", price(200, qty(1, "kg"))]]);
    const scaled = value(scaleRecipe(r, 4));
    value(recipeNutrients(r, foods));
    value(recipeCost(r, foods, prices));
    expect(JSON.stringify(r)).toBe(before);
    expect(Object.isFrozen(scaled)).toBe(true);
  });
});
