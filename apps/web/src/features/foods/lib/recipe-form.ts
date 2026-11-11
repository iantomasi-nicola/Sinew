import { createQuantity, createRecipe, err, FOOD_ROLES, type Food, type Recipe, type RecipeIngredient, type RecipePortion, type Result, type Unit } from "@sinew/domain";
import { z } from "zod";
import { SizeSchema, type SizeValue } from "./food-form";
import { parseDecimal } from "./numbers";

/* Same idea as the food form: the state is what the person typed, the domain factory decides what is valid. */

const IngredientSchema = z.object({
  /** Identity of the row on screen, so a row keeps its fields when another is removed. Not stored in the recipe. */
  rowId: z.string().min(1),
  foodId: z.string().min(1),
  /** `null` while the quantity is empty or not a number. */
  quantity: SizeSchema.nullable(),
});
export type IngredientRow = z.infer<typeof IngredientSchema>;

export const RecipeFormSchema = z.object({
  name: z.string(),
  servings: z.string(),
  ingredients: z.array(IngredientSchema),
  method: z.string(),
  time: z.string(),
  /** The role in a meal for the filling towards the limits; empty: none. A draft saved before this existed has none. */
  role: z.enum([...FOOD_ROLES, ""]).default(""),
  /** The range of servings of one entry, as typed; both empty: not stated. */
  portionMin: z.string().default(""),
  portionMax: z.string().default(""),
});
export type RecipeForm = z.infer<typeof RecipeFormSchema>;

export const RecipeDraftSchema = z.object({ form: RecipeFormSchema });
export type RecipeDraft = z.infer<typeof RecipeDraftSchema>;

export function emptyRecipeForm(): RecipeForm {
  return { name: "", servings: "1", ingredients: [], method: "", time: "", role: "", portionMin: "", portionMax: "" };
}

export function formFromRecipe(recipe: Recipe, newRowId: () => string): RecipeForm {
  return {
    name: recipe.name,
    servings: String(recipe.servings),
    ingredients: recipe.ingredients.map((i) => ({ rowId: newRowId(), foodId: i.foodId, quantity: { amount: i.quantity.amount, unit: i.quantity.unit } })),
    method: recipe.method ?? "",
    time: recipe.timeMinutes === undefined ? "" : String(recipe.timeMinutes),
    role: recipe.role ?? "",
    portionMin: recipe.portion === undefined ? "" : String(recipe.portion.min),
    portionMax: recipe.portion === undefined ? "" : String(recipe.portion.max),
  };
}

export function sameRecipeForm(a: RecipeForm, b: RecipeForm): boolean {
  // Row ids are identity on screen, not content: two forms with the same foods and quantities are the same recipe.
  const content = (f: RecipeForm): string => JSON.stringify([f.name, f.servings, f.method, f.time, f.role, f.portionMin, f.portionMax, f.ingredients.map((i) => [i.foodId, i.quantity])]);
  return content(a) === content(b);
}

/** The usual units for an ingredient: the basis of the food, its kilo or litre, and pieces or packs when the food declares their size. */
export function unitsFor(food: Food): readonly [Unit, ...Unit[]] {
  const [first, second] = food.basis === "g" ? (["g", "kg"] as const) : (["ml", "l"] as const);
  const rest: Unit[] = [second];
  if (food.pieceSize !== null) rest.push("piece");
  if (food.packSize !== null) rest.push("pack");
  return [first, ...rest];
}

export type RecipeProblemCode = "required" | "too-long" | "servings" | "no-ingredients" | "quantity" | "time" | "portion" | "unknown";
export type RecipeProblem = Readonly<{ field: "name" | "servings" | "ingredients" | "time" | "portion" | "form"; rowId?: string; code: RecipeProblemCode }>;

function quantityOf(size: SizeValue) {
  const made = createQuantity(size.amount, size.unit);
  return made.ok ? made.value : null;
}

function servingsOf(text: string): number | null {
  const parsed = parseDecimal(text);
  return parsed.kind === "number" && Number.isSafeInteger(parsed.value) && parsed.value >= 1 ? parsed.value : null;
}

/** The typed range of servings: `null` when both bounds are empty, `invalid` when only one is typed or a bound is not a positive number (the domain checks the rest). */
function portionOf(form: RecipeForm): RecipePortion | null | "invalid" {
  const low = parseDecimal(form.portionMin);
  const high = parseDecimal(form.portionMax);
  if (low.kind === "empty" && high.kind === "empty") return null;
  if (low.kind !== "number" || high.kind !== "number" || !(low.value > 0) || low.value > high.value) return "invalid";
  return { min: low.value, max: high.value };
}

export function buildRecipe(form: RecipeForm, id: string): Result<Recipe, readonly RecipeProblem[]> {
  const problems: RecipeProblem[] = [];
  const name = form.name.trim();
  if (name === "") problems.push({ field: "name", code: "required" });
  else if (name.length > 120) problems.push({ field: "name", code: "too-long" });
  const servings = servingsOf(form.servings);
  if (servings === null) problems.push({ field: "servings", code: "servings" });
  if (form.ingredients.length === 0) problems.push({ field: "ingredients", code: "no-ingredients" });

  const ingredients: RecipeIngredient[] = [];
  for (const row of form.ingredients) {
    const quantity = row.quantity === null ? null : quantityOf(row.quantity);
    if (quantity === null || quantity.amount <= 0) problems.push({ field: "ingredients", rowId: row.rowId, code: "quantity" });
    else ingredients.push({ foodId: row.foodId, quantity });
  }

  let timeMinutes: number | undefined;
  if (form.time.trim() !== "") {
    const parsed = parseDecimal(form.time);
    if (parsed.kind !== "number" || parsed.value <= 0) problems.push({ field: "time", code: "time" });
    else timeMinutes = parsed.value;
  }
  const portion = portionOf(form);
  if (portion === "invalid") problems.push({ field: "portion", code: "portion" });
  if (problems.length > 0 || servings === null || portion === "invalid") return err(problems);

  const made = createRecipe({
    id,
    name,
    servings,
    ingredients,
    ...(form.method.trim() === "" ? {} : { method: form.method.trim() }),
    ...(timeMinutes === undefined ? {} : { timeMinutes }),
    ...(form.role === "" ? {} : { role: form.role }),
    ...(portion === null ? {} : { portion }),
  });
  if (made.ok) return made;
  return err([made.error === "invalid-portion" ? { field: "portion", code: "portion" } : { field: "form", code: "unknown" }]);
}

/**
 * The recipe as far as it can be counted right now, for live totals: rows without a usable quantity or whose food is gone are
 * left out (and counted by the caller). `null` when nothing is left to count.
 */
export function previewRecipe(form: RecipeForm, foods: ReadonlyMap<string, Food>): Recipe | null {
  const servings = servingsOf(form.servings) ?? 1;
  const ingredients: RecipeIngredient[] = [];
  for (const row of form.ingredients) {
    const quantity = row.quantity === null ? null : quantityOf(row.quantity);
    if (quantity !== null && quantity.amount > 0 && foods.has(row.foodId)) ingredients.push({ foodId: row.foodId, quantity });
  }
  const made = createRecipe({ id: "preview", name: "preview", servings, ingredients });
  return made.ok ? made.value : null;
}
