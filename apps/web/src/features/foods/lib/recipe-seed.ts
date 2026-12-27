import { z } from "zod";
import { SizeSchema } from "./food-form";
import type { RecipeForm } from "./recipe-form";

/*
  A seed for the recipe editor: a name and the ingredients another screen already knows (the foods of a meal of the Meal Plan).
  It travels in the navigation state of `/recipes/new`, which the browser keeps across a reload, and is read here like any
  other outside data: through a schema, and a row that does not hold up is left out. Nothing is written until the recipe is saved.
*/

export const RecipeSeedSchema = z.object({
  name: z.string(),
  /** How many portions the meal had, when the screen that sends the seed knows; absent: one. */
  servings: z.number().int().min(1).max(100).optional(),
  ingredients: z.array(z.object({ foodId: z.string().min(1), quantity: SizeSchema })),
});
export type RecipeSeed = z.infer<typeof RecipeSeedSchema>;

/** The navigation state that opens the recipe editor with `seed`. */
export const recipeSeedState = (seed: RecipeSeed): { readonly recipeSeed: RecipeSeed } => ({ recipeSeed: seed });

/** The seed in a navigation state, or `null` when there is none or it is not valid. */
export function readRecipeSeed(state: unknown): RecipeSeed | null {
  const parsed = z.object({ recipeSeed: RecipeSeedSchema }).safeParse(state);
  return parsed.success ? parsed.data.recipeSeed : null;
}

/** The form of the new recipe: the portions the seed says (else one), the ingredients whose food still exists, the rest dropped. */
export function formFromSeed(seed: RecipeSeed, knownFoods: ReadonlySet<string>, newRowId: () => string): RecipeForm {
  return {
    name: seed.name.slice(0, 120),
    servings: String(seed.servings ?? 1),
    ingredients: seed.ingredients
      .filter((i) => knownFoods.has(i.foodId))
      .map((i) => ({ rowId: newRowId(), foodId: i.foodId, quantity: { amount: i.quantity.amount, unit: i.quantity.unit } })),
    method: "",
    time: "",
    role: "",
    portionMin: "",
    portionMax: "",
  };
}
