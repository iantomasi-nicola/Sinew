import { conversionFor, FOOD_ROLES, nutrientsOf, type Food, type FoodRole } from "./food";
import { costOf, scaleMoney, sumCosts, type Cost, type Currency, type Price } from "./money";
import { perPortion, sumNutrients, type NutrientAmounts, type NutrientTotals } from "./nutrition";
import { scaleQuantity, type Quantity } from "./quantity";
import { err, ok, type Result } from "./result";

export type RecipeIngredient = Readonly<{ foodId: string; quantity: Quantity }>;

/** The range of servings one planned entry of the recipe may have, for the filling towards the limits (a bound in servings, not grams). */
export type RecipePortion = Readonly<{ min: number; max: number }>;

/** The largest number of servings a range may reach: a typo («200») is not a portion. */
export const RECIPE_PORTION_LIMIT = 20;

declare const recipeBrand: unique symbol;

export type Recipe = Readonly<{
  id: string;
  name: string;
  /** Whole number of portions the ingredients make, at least 1. */
  servings: number;
  ingredients: readonly RecipeIngredient[];
  method?: string;
  timeMinutes?: number;
  /** Which part of a meal the recipe is for, if the person said so; without it the filling towards the limits does not use the recipe. */
  role?: FoodRole;
  /** The range of servings of one entry, if the person said so (otherwise the prudent range of the filling applies). */
  portion?: RecipePortion;
  [recipeBrand]: true;
}>;

export type RecipeInput = Readonly<{
  id: string;
  name: string;
  servings: number;
  ingredients: readonly RecipeIngredient[];
  method?: string;
  timeMinutes?: number;
  role?: FoodRole;
  portion?: RecipePortion;
}>;

export type RecipeError =
  | "invalid-id"
  | "invalid-name"
  | "invalid-servings"
  | "no-ingredients"
  | "invalid-ingredient"
  | "duplicate-ingredient"
  | "invalid-time"
  | "invalid-role"
  | "invalid-portion"
  | "unknown-food"
  | "conversion-required"
  | "currency-mismatch"
  | "out-of-range";

function isServings(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function freezeRecipe(input: RecipeInput, ingredients: readonly RecipeIngredient[]): Recipe {
  return Object.freeze({
    id: input.id,
    name: input.name,
    servings: input.servings,
    ingredients: Object.freeze(ingredients.map((i) => Object.freeze({ foodId: i.foodId, quantity: i.quantity }))),
    ...(input.method === undefined ? {} : { method: input.method }),
    ...(input.timeMinutes === undefined ? {} : { timeMinutes: input.timeMinutes }),
    ...(input.role === undefined ? {} : { role: input.role }),
    ...(input.portion === undefined ? {} : { portion: Object.freeze({ min: input.portion.min, max: input.portion.max }) }),
  }) as Recipe;
}

export function createRecipe(input: RecipeInput): Result<Recipe, RecipeError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name === "" || name.length > 120) return err("invalid-name");
  if (!isServings(input.servings)) return err("invalid-servings");
  if (!Array.isArray(input.ingredients) || input.ingredients.length === 0) return err("no-ingredients");

  const seen = new Set<string>();
  for (const ingredient of input.ingredients) {
    if (typeof ingredient.foodId !== "string" || ingredient.foodId.trim() === "") return err("invalid-ingredient");
    if (!(ingredient.quantity.amount > 0)) return err("invalid-ingredient");
    if (seen.has(ingredient.foodId)) return err("duplicate-ingredient");
    seen.add(ingredient.foodId);
  }
  if (input.timeMinutes !== undefined && (typeof input.timeMinutes !== "number" || !Number.isFinite(input.timeMinutes) || input.timeMinutes <= 0)) {
    return err("invalid-time");
  }
  if (input.role !== undefined && !(FOOD_ROLES as readonly string[]).includes(input.role)) return err("invalid-role");
  if (input.portion !== undefined) {
    const { min, max } = input.portion;
    const finite = typeof min === "number" && typeof max === "number" && Number.isFinite(min) && Number.isFinite(max);
    if (!finite || !(min > 0) || min > max || max > RECIPE_PORTION_LIMIT) return err("invalid-portion");
  }
  return ok(freezeRecipe({ ...input, name }, input.ingredients));
}

/** Same recipe for a different number of portions: every quantity moves by `servings / recipe.servings`. */
export function scaleRecipe(recipe: Recipe, servings: number): Result<Recipe, RecipeError> {
  if (!isServings(servings)) return err("invalid-servings");
  const factor = servings / recipe.servings;
  const ingredients: RecipeIngredient[] = [];
  for (const ingredient of recipe.ingredients) {
    const scaled = scaleQuantity(ingredient.quantity, factor);
    if (!scaled.ok) return err("out-of-range");
    ingredients.push({ foodId: ingredient.foodId, quantity: scaled.value });
  }
  return ok(freezeRecipe({ ...recipe, servings }, ingredients));
}

export type RecipeNutrients = Readonly<{ total: NutrientTotals; perServing: NutrientTotals }>;

/** Nutrients of the whole recipe and of one portion. A missing datum stays missing: it lowers `coverage`, it is never 0. */
export function recipeNutrients(recipe: Recipe, foods: ReadonlyMap<string, Food>): Result<RecipeNutrients, RecipeError> {
  const parts: NutrientAmounts[] = [];
  for (const ingredient of recipe.ingredients) {
    const food = foods.get(ingredient.foodId);
    if (food === undefined) return err("unknown-food");
    const amounts = nutrientsOf(food, ingredient.quantity);
    if (!amounts.ok) return err(amounts.error === "conversion-required" ? "conversion-required" : "out-of-range");
    parts.push(amounts.value);
  }
  const total = sumNutrients(parts);
  return ok({ total, perServing: perPortion(total, recipe.servings) });
}

export type RecipeCost = Readonly<{
  /** Cost of the ingredients that have a price; `null` when none has one. */
  cost: Cost | null;
  perServing: Cost | null;
  pricedIngredients: number;
  /** Food ids without a price: the cost above does not include them. */
  missingPrice: readonly string[];
  /** True when `missingPrice` is not empty: the cost is a lower bound. */
  partial: boolean;
}>;

/** Cost of the priced ingredients only: an ingredient without a price is listed, never counted as free. */
export function recipeCost(
  recipe: Recipe,
  foods: ReadonlyMap<string, Food>,
  prices: ReadonlyMap<string, Price>,
): Result<RecipeCost, RecipeError> {
  const costs: Cost[] = [];
  const missingPrice: string[] = [];
  let currency: Currency | null = null;

  for (const ingredient of recipe.ingredients) {
    const price = prices.get(ingredient.foodId);
    if (price === undefined) {
      missingPrice.push(ingredient.foodId);
      continue;
    }
    const food = foods.get(ingredient.foodId);
    if (food === undefined) return err("unknown-food");
    currency ??= price.money.currency;
    if (price.money.currency !== currency) return err("currency-mismatch");
    // The food's declared size bridges either side: pieces/packs in the recipe, or a price per piece/pack.
    const conversion = conversionFor(food, ingredient.quantity.unit) ?? conversionFor(food, price.per.unit);
    const cost = costOf(price, ingredient.quantity, conversion);
    if (!cost.ok) return err(cost.error === "conversion-required" ? "conversion-required" : "out-of-range");
    costs.push(cost.value);
  }

  const partial = missingPrice.length > 0;
  if (currency === null) {
    return ok({ cost: null, perServing: null, pricedIngredients: 0, missingPrice, partial });
  }
  const sum = sumCosts(costs, currency);
  if (!sum.ok) return err(sum.error === "currency-mismatch" ? "currency-mismatch" : "out-of-range");
  const share = scaleMoney(sum.value.money, 1, recipe.servings);
  if (!share.ok) return err("out-of-range");
  return ok({
    cost: sum.value,
    perServing: { money: share.value, estimated: sum.value.estimated },
    pricedIngredients: costs.length,
    missingPrice,
    partial,
  });
}
