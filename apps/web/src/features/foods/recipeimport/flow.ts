import { foodToData, nameUuid, putRecords, recipeToData, type WriteError } from "@sinew/data";
import {
  acceptRecipeImport,
  createAiOrigin,
  err,
  ok,
  proposeRecipe,
  type Food,
  type IngredientChoice,
  type IngredientMatch,
  type IsoDate,
  type RecipeImportProposal,
  type RecipeReading,
  type Result,
  type Unit,
} from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { unitsFor } from "../lib/recipe-form";

/** Where the ids of the foods a recipe import creates come from: the same name in the same import always gives the same id. */
const NEW_FOOD_NAMESPACE = "6c1d0f2a-93b4-4e58-a7c1-5d2e8b4f9a30";

export interface ProposalInput {
  readonly reading: RecipeReading;
  readonly matches: readonly IngredientMatch[];
  readonly foods: readonly Food[];
  readonly recipeId: string;
  readonly model: string;
  readonly at: string;
  readonly choices: ReadonlyMap<number, IngredientChoice>;
  /** What the person typed, if anything: they win over what was read. */
  readonly name: string | null;
  readonly servings: number | null;
}

/** The recipe the reading proposes with the person's choices; `null` only when the origin cannot be built (a model name that is empty). */
export function buildProposal(input: ProposalInput): RecipeImportProposal | null {
  const origin = createAiOrigin(input.model, input.at as IsoDate);
  if (!origin.ok) return null;
  const typed = input.name?.trim() ?? "";
  // A name typed on the review counts as written: it is the person's, not the model's.
  const reading: RecipeReading = typed === "" ? input.reading : { ...input.reading, title: { value: typed, state: "read" } };
  const made = proposeRecipe(reading, input.matches, {
    recipeId: input.recipeId,
    origin: origin.value,
    foods: input.foods,
    newFoodId: (key) => nameUuid(NEW_FOOD_NAMESPACE, `${input.recipeId}:${key}`),
    choices: input.choices,
    ...(input.servings === null ? {} : { servings: input.servings }),
  });
  return made.ok ? made.value : null;
}

/** The units a line can be typed in: those of its food, or grams or millilitres for a food that does not exist yet. */
export function unitsOfLine(food: Food | undefined, newBasis: "g" | "ml" | null): readonly [Unit, ...Unit[]] {
  if (food !== undefined) return unitsFor(food);
  return newBasis === "ml" ? ["ml", "l"] : ["g", "kg"];
}

export type ImportSaveError = "not-ready" | "invalid-food" | WriteError["code"];

/** Saves the recipe and the new foods it needs, together or not at all. Refused while anything blocks: an incomplete import is never saved. */
export async function saveImport(runtime: AppRuntime, proposal: RecipeImportProposal): Promise<Result<string, ImportSaveError>> {
  const accepted = acceptRecipeImport(proposal);
  if (!accepted.ok) return err(accepted.error.code === "not-ready" ? "not-ready" : "invalid-food");
  const { recipe, foods } = accepted.value;
  const written = await putRecords(runtime.data.ctx, [
    ...foods.map((food) => ({ key: { collection: "foods" as const, id: food.id }, data: foodToData(food) })),
    { key: { collection: "recipes" as const, id: recipe.id }, data: recipeToData(recipe) },
  ]);
  return written.ok ? ok(recipe.id) : err(written.error.code);
}
