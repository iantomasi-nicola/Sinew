import type { StoredRecord } from "../record";
import { foodToData, movementToData, planItemToData, recipeToData } from "../domain-records";
import { mealLogToData, weighInToData } from "../training-records";
// A test-only deep import: the synthetic world lives with the domain tests that also use it.
import { stream, type ScaleWorld } from "../../../domain/src/test-support/scale-world";
import { stamp } from "./fixtures";

/** Every record of the synthetic five-year world, as the store holds it. Nothing here comes from a real backup. */
export function scaleRecords(world: ScaleWorld, wall: number, node = "dev-a"): StoredRecord[] {
  const out: StoredRecord[] = [];
  let counter = 0;
  const add = (collection: string, id: string, data: StoredRecord["data"]): void => {
    out.push({ collection, id, data, hlc: stamp(wall, counter, node), deleted: false });
    counter += 1;
  };
  for (const food of world.foods.values()) add("foods", food.id, foodToData(food));
  for (const recipe of world.recipes.values()) add("recipes", recipe.id, recipeToData(recipe));
  for (const item of world.plan) add("plan_items", item.id, planItemToData(item));
  for (const movement of world.movements) add("stock_movements", movement.id, movementToData(movement));
  for (const entry of world.log) add("meal_log", entry.id, mealLogToData(entry));
  for (const weighIn of world.weighIns) add("weigh_ins", weighIn.id, weighInToData(weighIn));
  return out;
}

/**
 * A SYNTHETIC backup of the old Engine (format v3) with years of use: `foods` foods, `recipes` recipes, `days` days of
 * plan with five entries, a weight a day, a pantry and a price for a quarter of the foods. Same options, same file.
 */
export function scaleLegacyBackup(options: { seed?: number; foods?: number; recipes?: number; days?: number } = {}): Record<string, unknown> {
  const random = stream(options.seed ?? 99);
  const below = (n: number): number => {
    const v = random() * n;
    return v - (v % 1);
  };
  const foodCount = options.foods ?? 2000;
  const recipeCount = options.recipes ?? 400;
  const dayCount = options.days ?? 1800;
  const foodId = (i: number): string => `lf-${i}`;

  const foods: Record<string, unknown> = {};
  for (let i = 0; i < foodCount; i += 1) {
    foods[foodId(i)] = {
      id: foodId(i),
      name: `Synthetic legacy food ${i}`,
      brand: "",
      unit: "g",
      per: { kcal: 50 + below(400), p: below(25), c: below(40), f: below(15), fib: null },
      servings: [],
      pack: i % 3 === 0 ? 500 : 0,
      cat: "pantry",
      role: "C",
      meals: ["m"],
      source: "custom",
    };
  }
  const recipes: Record<string, unknown> = {};
  for (let i = 0; i < recipeCount; i += 1) {
    const base = below(foodCount);
    recipes[`lr-${i}`] = {
      id: `lr-${i}`,
      name: `Synthetic legacy recipe ${i}`,
      servings: 1 + below(4),
      ingredients: [0, 1, 2].map((k) => ({ food: foodId((base + k * 7) % foodCount), g: 50 + below(200) })),
    };
  }
  const days: Record<string, unknown> = {};
  const logm: Record<string, { month: string; days: Record<string, unknown> }> = {};
  const start = Date.UTC(2021, 10, 1);
  for (let d = 0; d < dayCount; d += 1) {
    const date = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
    const meals: Record<string, unknown[]> = {};
    for (const [k, slot] of ["breakfast", "lunch", "dinner", "snack", "evening"].entries()) {
      meals[slot] = [
        k % 2 === 0 || below(5) === 0
          ? { id: `it-${d}-${k}`, kind: "food", ref: foodId(below(foodCount)), qty: 50 + below(250), eaten: below(2) === 0 }
          : { id: `it-${d}-${k}`, kind: "recipe", ref: `lr-${below(recipeCount)}`, qty: 1, eaten: below(2) === 0 },
      ];
    }
    days[date] = { date, meals };
    const month = date.slice(0, 7);
    const bucket = logm[month] ?? { month, days: {} };
    bucket.days[date] = { weight: 70 + below(100) / 10, weightSrc: "man" };
    logm[month] = bucket;
  }
  const pantry: Record<string, unknown> = {};
  const prices: Record<string, unknown> = {};
  for (let i = 0; i < foodCount; i += 4) {
    pantry[foodId(i)] = { g: 100 + below(900) };
    prices[foodId(i)] = { eur: 1 + below(900) / 100, g: 1000, at: "2026-10-01" };
  }
  return {
    app: "Engine",
    version: 3,
    exported: "2026-10-05T08:00:00.000Z",
    settings: { onboarded: true },
    foods,
    recipes,
    days,
    logm,
    shop: { pantry, prices },
  };
}
