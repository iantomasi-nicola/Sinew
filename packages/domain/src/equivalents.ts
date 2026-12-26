import { FILL_ROUNDING_STEP, FILL_SERVINGS_STEP } from "./fillplan";
import type { Food } from "./food";
import { planItemNutrients, type PlanItem, type PlanRef } from "./mealplan";
import { createQuantity } from "./quantity";
import type { Recipe } from "./recipe";

/**
 * «Replace with…» (SNW-1460): the foods or recipes that can stand in for a plan entry. It reuses what the filling knows (the
 * meal role, the rounding steps, the exclusions and favourites) and invents no formula: the candidate is portioned to the SAME ENERGY
 * as the entry, and counts as equivalent when the macros keep the same shape, that is when the energy that would move between
 * protein, carbohydrate and fat (4, 4 and 9 kcal per gram, the Atwater general factors the energy of the app is built on) is within
 * `tolerance` of the entry's energy. The default (20 %) is an engineering choice, not a physiological threshold. A food without a
 * role, or with an unknown energy or macro, has no equivalents: nothing is guessed.
 */
export const EQUIVALENT_TOLERANCE = 0.2;
const DEFAULT_LIMIT = 8;
/** The energy of the candidate may differ from the entry's by this share after rounding the amount to a step. */
const KCAL_SLACK = 0.1;
const KCAL_PER_GRAM = { protein: 4, carbs: 4, fat: 9 } as const;

export type Equivalent = Readonly<{
  /** The entry with the candidate and the amount that matches the energy. */
  ref: PlanRef;
  /** The share of the entry's energy that moves between macros: 0 is the same shape. */
  shift: number;
  inPantry: boolean;
  favourite: boolean;
}>;

export type EquivalentsInput = Readonly<{
  foods: ReadonlyMap<string, Food>;
  recipes: ReadonlyMap<string, Recipe>;
  tolerance?: number;
  limit?: number;
  /** Whether a candidate is made of something in the pantry (preferred, never required). */
  inPantry?: (ref: PlanRef) => boolean;
  favouriteFoods?: ReadonlySet<string>;
  favouriteRecipes?: ReadonlySet<string>;
  excludedFoods?: ReadonlySet<string>;
  excludedRecipes?: ReadonlySet<string>;
}>;

type Macros = Readonly<{ kcal: number; protein: number; carbs: number; fat: number }>;

function macrosOf(item: PlanItem, ref: PlanRef, input: EquivalentsInput): Macros | null {
  const n = planItemNutrients({ ...item, ref }, input.foods, input.recipes);
  if (!n.ok) return null;
  const { kcal, protein, carbs, fat } = n.value;
  return kcal === null || protein === null || carbs === null || fat === null ? null : { kcal, protein, carbs, fat };
}

const shiftOf = (a: Macros, b: Macros): number =>
  (abs(a.protein - b.protein) * KCAL_PER_GRAM.protein + abs(a.carbs - b.carbs) * KCAL_PER_GRAM.carbs + abs(a.fat - b.fat) * KCAL_PER_GRAM.fat) / a.kcal;

const abs = (x: number): number => (x < 0 ? -x : x);
const roundTo = (x: number, step: number): number => {
  const q = x / step + 0.5;
  const whole = q - (q % 1);
  return whole * step;
};

/** The foods and recipes that can replace `item`, the best first: what is in the pantry, then favourites, then the closest macros. */
export function equivalentsFor(item: PlanItem, input: EquivalentsInput): readonly Equivalent[] {
  const ref = item.ref;
  if (ref.kind === "free") return [];
  const own = macrosOf(item, ref, input);
  if (own === null || !(own.kcal > 0)) return [];
  const tolerance = input.tolerance ?? EQUIVALENT_TOLERANCE;
  const found: Equivalent[] = [];
  const consider = (candidate: PlanRef, favourite: boolean): void => {
    const macros = macrosOf(item, candidate, input);
    if (macros === null || abs(macros.kcal - own.kcal) / own.kcal > KCAL_SLACK) return;
    const shift = shiftOf(own, macros);
    if (shift > tolerance) return;
    found.push({ ref: candidate, shift, inPantry: input.inPantry?.(candidate) ?? false, favourite });
  };

  if (ref.kind === "food") {
    const source = input.foods.get(ref.foodId);
    if (source === undefined || source.role === null) return [];
    for (const food of input.foods.values()) {
      if (food.id === source.id || food.role !== source.role || input.excludedFoods?.has(food.id) === true) continue;
      const per = food.per100.kcal;
      if (per === null || !(per > 0)) continue;
      const amount = roundTo((own.kcal / per) * 100, FILL_ROUNDING_STEP);
      const quantity = createQuantity(amount, food.basis);
      if (!(amount > 0) || !quantity.ok) continue;
      consider({ kind: "food", foodId: food.id, quantity: quantity.value }, input.favouriteFoods?.has(food.id) === true);
    }
  } else {
    const source = input.recipes.get(ref.recipeId);
    if (source === undefined || source.role === undefined) return [];
    for (const recipe of input.recipes.values()) {
      if (recipe.id === source.id || recipe.role !== source.role || input.excludedRecipes?.has(recipe.id) === true) continue;
      if (input.excludedFoods !== undefined && recipe.ingredients.some((i) => input.excludedFoods?.has(i.foodId) === true)) continue;
      const one = macrosOf(item, { kind: "recipe", recipeId: recipe.id, servings: 1 }, input);
      if (one === null || !(one.kcal > 0)) continue;
      const rounded = roundTo(own.kcal / one.kcal, FILL_SERVINGS_STEP);
      const servings = rounded < FILL_SERVINGS_STEP ? FILL_SERVINGS_STEP : rounded;
      consider({ kind: "recipe", recipeId: recipe.id, servings }, input.favouriteRecipes?.has(recipe.id) === true);
    }
  }

  const key = (e: Equivalent): string => (e.ref.kind === "food" ? e.ref.foodId : e.ref.kind === "recipe" ? e.ref.recipeId : "");
  found.sort((a, b) => Number(b.inPantry) - Number(a.inPantry) || Number(b.favourite) - Number(a.favourite) || a.shift - b.shift || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return found.slice(0, input.limit ?? DEFAULT_LIMIT);
}
