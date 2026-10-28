import { amountInBasis, recipeCost, recipeNutrients, type Food, type NutrientKey, type Price, type Recipe, type RecipeCost, type RecipeNutrients } from "@sinew/domain";

/** The four values every food should state; when one is missing from an ingredient, the totals say so. */
export const MAIN_NUTRIENTS = ["kcal", "protein", "carbs", "fat"] as const satisfies readonly NutrientKey[];

export interface MissingData {
  readonly foodId: string;
  readonly name: string;
  readonly keys: readonly NutrientKey[];
}

export type RecipeSummary =
  | { readonly kind: "empty" }
  /** Ingredients in pieces or packs of a food that does not say what a piece or a pack is: no honest total exists yet. */
  | { readonly kind: "blocked"; readonly foodIds: readonly string[] }
  | {
      readonly kind: "ready";
      readonly nutrients: RecipeNutrients;
      readonly missing: readonly MissingData[];
      /** `null` when the cost could not be worked out (for example prices in two currencies). */
      readonly cost: RecipeCost | null;
    };

/** Nutrients and cost of a recipe with its coverage: unknown stays unknown, a missing price is listed and never free. */
export function summarizeRecipe(recipe: Recipe | null, foods: ReadonlyMap<string, Food>, prices: ReadonlyMap<string, Price>): RecipeSummary {
  if (recipe === null) return { kind: "empty" };
  const blocked = recipe.ingredients.filter((i) => {
    const food = foods.get(i.foodId);
    return food === undefined || !amountInBasis(food, i.quantity).ok;
  });
  if (blocked.length > 0) return { kind: "blocked", foodIds: blocked.map((i) => i.foodId) };
  const nutrients = recipeNutrients(recipe, foods);
  if (!nutrients.ok) return { kind: "blocked", foodIds: [] };
  const missing: MissingData[] = [];
  for (const ingredient of recipe.ingredients) {
    const food = foods.get(ingredient.foodId);
    if (food === undefined) continue;
    const keys = MAIN_NUTRIENTS.filter((key) => food.per100[key] === null);
    if (keys.length > 0) missing.push({ foodId: food.id, name: food.name, keys });
  }
  const cost = recipeCost(recipe, foods, prices);
  return { kind: "ready", nutrients: nutrients.value, missing, cost: cost.ok ? cost.value : null };
}
