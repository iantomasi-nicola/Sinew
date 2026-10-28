import { createQuantity, createRecipe, err, type Food, type Recipe, type RecipeIngredient, type Result, type Unit } from "@sinew/domain";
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
});
export type RecipeForm = z.infer<typeof RecipeFormSchema>;

export const RecipeDraftSchema = z.object({ form: RecipeFormSchema });
export type RecipeDraft = z.infer<typeof RecipeDraftSchema>;

export function emptyRecipeForm(): RecipeForm {
  return { name: "", servings: "1", ingredients: [], method: "", time: "" };
}

export function formFromRecipe(recipe: Recipe, newRowId: () => string): RecipeForm {
  return {
    name: recipe.name,
    servings: String(recipe.servings),
    ingredients: recipe.ingredients.map((i) => ({ rowId: newRowId(), foodId: i.foodId, quantity: { amount: i.quantity.amount, unit: i.quantity.unit } })),
    method: recipe.method ?? "",
    time: recipe.timeMinutes === undefined ? "" : String(recipe.timeMinutes),
  };
}

export function sameRecipeForm(a: RecipeForm, b: RecipeForm): boolean {
  // Row ids are identity on screen, not content: two forms with the same foods and quantities are the same recipe.
  const content = (form: RecipeForm) => JSON.stringify({ ...RecipeFormSchema.parse(form), ingredients: form.ingredients.map((i) => [i.foodId, i.quantity]) });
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

export type RecipeProblemCode = "required" | "too-long" | "servings" | "no-ingredients" | "quantity" | "time" | "unknown";
export type RecipeProblem = Readonly<{ field: "name" | "servings" | "ingredients" | "time" | "form"; rowId?: string; code: RecipeProblemCode }>;

function quantityOf(size: SizeValue) {
  const made = createQuantity(size.amount, size.unit);
  return made.ok ? made.value : null;
}

function servingsOf(text: string): number | null {
  const parsed = parseDecimal(text);
  return parsed.kind === "number" && Number.isSafeInteger(parsed.value) && parsed.value >= 1 ? parsed.value : null;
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
  if (problems.length > 0 || servings === null) return err(problems);

  const made = createRecipe({
    id,
    name,
    servings,
    ingredients,
    ...(form.method.trim() === "" ? {} : { method: form.method.trim() }),
    ...(timeMinutes === undefined ? {} : { timeMinutes }),
  });
  return made.ok ? made : err([{ field: "form", code: "unknown" }]);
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
