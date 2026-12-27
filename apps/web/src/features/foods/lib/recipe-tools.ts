import { normalizeName, recipeNutrients, type Food, type FoodRole, type Recipe } from "@sinew/domain";
import { parseDecimal } from "./numbers";
import type { RecipeForm } from "./recipe-form";

/*
  Small pure helpers of the recipe screens: scaling the portions of a recipe, a copy of a recipe, and the order and filter of the list.
  Nothing here writes.
*/

// ---------------------------------------------------------------- scaling

const wholeServings = (text: string): number | null => {
  const parsed = parseDecimal(text);
  return parsed.kind === "number" && Number.isSafeInteger(parsed.value) && parsed.value >= 1 && parsed.value <= 100 ? parsed.value : null;
};

/**
 * The recipe for another number of servings: the servings change and every quantity grows or shrinks by the same ratio (units
 * stay as they are, a quantity still being typed stays empty). `null` when either number of servings is not a whole number from 1
 * to 100. Quantities are kept to six significant digits, so 100 g for 3 servings becomes 133.333 g for 4, not a long fraction.
 */
export function scaleRecipeForm(form: RecipeForm, servings: string, newRowId: () => string): RecipeForm | null {
  const from = wholeServings(form.servings);
  const to = wholeServings(servings);
  if (from === null || to === null) return null;
  const ratio = to / from;
  return {
    ...form,
    servings: String(to),
    ingredients: form.ingredients.map((row) => ({
      ...row,
      // A new row id so a field that shows the old number is built again with the new one.
      rowId: newRowId(),
      quantity: row.quantity === null ? null : { amount: Number((row.quantity.amount * ratio).toPrecision(6)), unit: row.quantity.unit },
    })),
  };
}

// ---------------------------------------------------------------- a copy

/** The form of a copy of a recipe: the same ingredients and method, a new row for each, and the name marked as a copy. */
export function copyRecipeForm(form: RecipeForm, suffix: string, newRowId: () => string): RecipeForm {
  const name = `${form.name.trim()} ${suffix}`.trim();
  return { ...form, name: name.length > 120 ? name.slice(0, 120) : name, ingredients: form.ingredients.map((row) => ({ ...row, rowId: newRowId() })) };
}

// ---------------------------------------------------------------- the list

export type RecipeOrder = "name" | "recent" | "kcal-low" | "kcal-high";
export type RecipeFilter = "all" | "complete" | "incomplete";
export const RECIPE_ORDERS: readonly RecipeOrder[] = ["name", "recent", "kcal-low", "kcal-high"];
export const RECIPE_FILTERS: readonly RecipeFilter[] = ["all", "complete", "incomplete"];

export interface RecipeEnergy {
  /** Kilocalories of one serving, `null` when nothing is known. */
  readonly kcal: number | null;
  /** Some ingredient has no energy value: `kcal` is a lower bound. */
  readonly partial: boolean;
}

/** Energy of one serving; a lower bound when some ingredient has no energy value, unknown (not zero) when nothing is known. */
export function energyOf(recipe: Recipe, foods: ReadonlyMap<string, Food>): RecipeEnergy {
  const made = recipeNutrients(recipe, foods);
  if (!made.ok || made.value.perServing.kcal.coverage <= 0) return { kcal: null, partial: true };
  const kcal = made.value.perServing.kcal;
  const missing = recipe.ingredients.some((i) => foods.get(i.foodId)?.per100.kcal === null);
  return { kcal: kcal.total, partial: missing || kcal.coverage < 1 };
}

/**
 * The recipes that match the words and the filter, in the chosen order. A recipe whose energy is unknown goes last whatever the
 * direction, so «lowest first» never starts with recipes that only have no data.
 */
export function arrangeRecipes(
  recipes: readonly Recipe[],
  foods: ReadonlyMap<string, Food>,
  touched: ReadonlyMap<string, number>,
  options: { readonly query: string; readonly order: RecipeOrder; readonly filter: RecipeFilter; readonly locale: string },
): readonly Recipe[] {
  const words = normalizeName(options.query).split(" ").filter((w) => w !== "");
  const energy = new Map(recipes.map((r) => [r.id, energyOf(r, foods)]));
  const collator = new Intl.Collator(options.locale, { sensitivity: "base", numeric: true });
  const byName = (a: Recipe, b: Recipe): number => collator.compare(a.name, b.name);
  const kcal = (r: Recipe): number | null => energy.get(r.id)?.kcal ?? null;
  const byEnergy = (direction: 1 | -1) => (a: Recipe, b: Recipe): number => {
    const ka = kcal(a);
    const kb = kcal(b);
    if (ka === null || kb === null) return ka === kb ? byName(a, b) : ka === null ? 1 : -1;
    return ka === kb ? byName(a, b) : direction * (ka - kb);
  };
  const compare = {
    name: byName,
    recent: (a: Recipe, b: Recipe): number => (touched.get(b.id) ?? 0) - (touched.get(a.id) ?? 0) || byName(a, b),
    "kcal-low": byEnergy(1),
    "kcal-high": byEnergy(-1),
  }[options.order];
  return recipes
    .filter((r) => words.every((w) => normalizeName(r.name).includes(w)))
    .filter((r) => options.filter === "all" || (options.filter === "complete") === !(energy.get(r.id)?.partial ?? true))
    .sort(compare);
}

/** The list with the row at `index` moved one place (`-1` up, `1` down); the same list when it cannot move. */
export function moveItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = [...items];
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row as T);
  return next;
}

const WEIGHT_IN_BASE: Readonly<Record<string, number>> = { g: 1, kg: 1000, ml: 1, l: 1000 };

/** The role of the heaviest ingredient (by g or ml) whose food has one: what «copy the role from the main food» proposes. Pieces and packs are not compared. */
export function mainRole(ingredients: RecipeForm["ingredients"], foods: ReadonlyMap<string, Food>): FoodRole | null {
  let best: { readonly weight: number; readonly role: FoodRole } | null = null;
  for (const row of ingredients) {
    const role = foods.get(row.foodId)?.role ?? null;
    const factor = row.quantity === null ? undefined : WEIGHT_IN_BASE[row.quantity.unit];
    if (role === null || row.quantity === null || factor === undefined) continue;
    const weight = row.quantity.amount * factor;
    if (best === null || weight > best.weight) best = { weight, role };
  }
  return best === null ? null : best.role;
}
