import { describe, expect, it } from "vitest";
import { createFood, createPlanItem, isIsoDate, type IsoDate, createQuantity, createRecipe, type Food, type FoodRole, type PlanItem, type Recipe } from "./index";
import { equivalentsFor } from "./equivalents";

// Synthetic foods, rounded from ordinary tables.
const ok = <T, E>(r: { ok: true; value: T } | { ok: false; error: E }): T => {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};
const g = (n: number) => ok(createQuantity(n, "g"));
const food = (id: string, role: FoodRole | null, kcal: number, protein: number, carbs: number, fat: number): Food =>
  ok(createFood({ id, name: id, basis: "g", per100: { kcal, protein, carbs, fat }, source: "user", role }));
const FOODS = new Map(
  [
    food("chicken", "P", 165, 31, 0, 3.6),
    food("turkey", "P", 150, 30, 0, 2.5),
    food("tofu", "P", 144, 15, 3, 9),
    food("beans", "P", 340, 21, 60, 1.2),
    food("rice", "C", 130, 2.7, 28, 0.3),
    food("mystery", "P", 100, 10, 0, 5),
    food("plain", null, 100, 10, 0, 5),
  ].map((f) => [f.id, f]),
);
const DAY: IsoDate = (() => {
  const d = "2026-11-02";
  if (!isIsoDate(d)) throw new Error(d);
  return d;
})();
const NO_RECIPES = new Map<string, Recipe>();
const item = (foodId: string, amount: number): PlanItem => ok(createPlanItem({ id: "i1", day: DAY, slot: "lunch", ref: { kind: "food", foodId, quantity: g(amount) } }));
const ids = (list: readonly { ref: { kind: string; foodId?: string; recipeId?: string } }[]): string[] => list.map((s) => s.ref.foodId ?? s.ref.recipeId ?? "");

describe("equivalents of a plan entry", () => {
  it("offers foods of the same role with about the same energy and macros, never the food itself or another role", () => {
    const swaps = equivalentsFor(item("chicken", 150), { foods: FOODS, recipes: NO_RECIPES });
    const names = ids(swaps);
    expect(names).toContain("turkey");
    expect(names).not.toContain("chicken");
    expect(names).not.toContain("rice");
    expect(names).not.toContain("plain");
    // Beans have the energy of the chicken but not its macros: outside the default tolerance.
    expect(names).not.toContain("beans");
  });

  it("gives the amount that matches the energy, in steps of 5 g", () => {
    const turkey = equivalentsFor(item("chicken", 150), { foods: FOODS, recipes: NO_RECIPES }).find((s) => s.ref.kind === "food" && s.ref.foodId === "turkey");
    // 150 g of chicken is 247.5 kcal: 165 g of turkey is 247.5 kcal.
    expect(turkey?.ref).toMatchObject({ kind: "food", quantity: { amount: 165, unit: "g" } });
  });

  it("a wider tolerance lets in what a narrow one refuses", () => {
    const narrow = ids(equivalentsFor(item("chicken", 150), { foods: FOODS, recipes: NO_RECIPES, tolerance: 0.05 }));
    const wide = ids(equivalentsFor(item("chicken", 150), { foods: FOODS, recipes: NO_RECIPES, tolerance: 1.5 }));
    expect(wide.length).toBeGreaterThan(narrow.length);
    expect(wide).toContain("beans");
  });

  it("puts what is in the pantry first, then favourites, and leaves out what the person excluded", () => {
    const base = { foods: FOODS, recipes: NO_RECIPES, tolerance: 1.5 };
    const plain = ids(equivalentsFor(item("chicken", 150), base));
    const withPantry = ids(equivalentsFor(item("chicken", 150), { ...base, inPantry: (ref) => ref.kind === "food" && ref.foodId === "beans" }));
    expect(withPantry[0]).toBe("beans");
    const fav = ids(equivalentsFor(item("chicken", 150), { ...base, favouriteFoods: new Set(["tofu"]) }));
    expect(fav[0]).toBe("tofu");
    const excluded = ids(equivalentsFor(item("chicken", 150), { ...base, excludedFoods: new Set(["turkey"]) }));
    expect(excluded).not.toContain("turkey");
    expect(plain).toContain("turkey");
  });

  it("says nothing when the food has no role, no energy or an unknown macro, instead of guessing", () => {
    expect(equivalentsFor(item("plain", 100), { foods: FOODS, recipes: NO_RECIPES })).toEqual([]);
    expect(equivalentsFor(item("ghost", 100), { foods: FOODS, recipes: NO_RECIPES })).toEqual([]);
  });

  it("limits the list", () => {
    expect(equivalentsFor(item("chicken", 150), { foods: FOODS, recipes: NO_RECIPES, tolerance: 1.5, limit: 1 })).toHaveLength(1);
  });

  it("swaps a recipe for a recipe of the same role, in servings of 0.5", () => {
    const recipe = (id: string, foodId: string, grams: number, role: FoodRole): Recipe => ok(createRecipe({ id, name: id, servings: 2, role, ingredients: [{ foodId, quantity: g(grams) }] }));
    const recipes = new Map([recipe("r1", "chicken", 300, "P"), recipe("r2", "turkey", 300, "P"), recipe("r3", "rice", 300, "C")].map((r) => [r.id, r]));
    const planned = ok(createPlanItem({ id: "i2", day: DAY, slot: "dinner", ref: { kind: "recipe", recipeId: "r1", servings: 1 } }));
    const swaps = equivalentsFor(planned, { foods: FOODS, recipes });
    expect(ids(swaps)).toEqual(["r2"]);
    // 1 serving of r1 is 247.5 kcal; r2 has 225 kcal a serving: 1 serving is within a step of 0.5.
    expect(swaps[0]?.ref).toMatchObject({ kind: "recipe", servings: 1 });
  });
});
