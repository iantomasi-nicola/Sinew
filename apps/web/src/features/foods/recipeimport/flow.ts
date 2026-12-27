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
import { buildFood, type FoodForm } from "../lib/food-form";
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
  /** The method as the person typed it (one step per line), or `null` when it was not touched: the one read stays. */
  readonly method?: string | null;
  /** The time in minutes as typed, or `null` when it was not touched. Empty or not a positive whole number: no time. */
  readonly time?: string | null;
}

const MINUTES_LIMIT = 10_080;

/** The reading with what the person corrected in the method and the time: typed text counts as written, like the name. */
function withTypedMethod(reading: RecipeReading, method: string | null, time: string | null): RecipeReading {
  const steps = method === null ? reading.steps : method.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  const typed = time === null ? null : Number(time.trim().replace(",", "."));
  const minutes = time === null ? reading.timeMinutes : typed !== null && Number.isInteger(typed) && typed > 0 && typed <= MINUTES_LIMIT ? { value: typed, state: "read" as const } : undefined;
  return { ...reading, steps, timeMinutes: minutes };
}

/** The recipe the reading proposes with the person's choices; `null` only when the origin cannot be built (a model name that is empty). */
export function buildProposal(input: ProposalInput): RecipeImportProposal | null {
  const origin = createAiOrigin(input.model, input.at as IsoDate);
  if (!origin.ok) return null;
  const typed = input.name?.trim() ?? "";
  // A name typed on the review counts as written: it is the person's, not the model's.
  const named: RecipeReading = typed === "" ? input.reading : { ...input.reading, title: { value: typed, state: "read" } };
  const reading = withTypedMethod(named, input.method ?? null, input.time ?? null);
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

/**
 * The new foods of the import as they will be saved: the ones the person completed on the review (with the AI or a reference
 * record) take the values of their form, the others stay empty. Only values travel: the id and the basis are the import's own.
 */
function withCompletions(foods: readonly Food[], completions: ReadonlyMap<string, FoodForm>): Result<readonly Food[], ImportSaveError> {
  const out: Food[] = [];
  for (const food of foods) {
    const form = completions.get(food.id);
    if (form === undefined) {
      out.push(food);
      continue;
    }
    const built = buildFood({ ...form, basis: food.basis }, food.id);
    if (!built.ok) return err("invalid-food");
    out.push(built.value);
  }
  return ok(out);
}

/** Saves the recipe and the new foods it needs, together or not at all. Refused while anything blocks: an incomplete import is never saved. */
export async function saveImport(runtime: AppRuntime, proposal: RecipeImportProposal, completions: ReadonlyMap<string, FoodForm> = new Map()): Promise<Result<string, ImportSaveError>> {
  const accepted = acceptRecipeImport(proposal);
  if (!accepted.ok) return err(accepted.error.code === "not-ready" ? "not-ready" : "invalid-food");
  const { recipe } = accepted.value;
  const foods = withCompletions(accepted.value.foods, completions);
  if (!foods.ok) return foods;
  const written = await putRecords(runtime.data.ctx, [
    ...foods.value.map((food) => ({ key: { collection: "foods" as const, id: food.id }, data: foodToData(food) })),
    { key: { collection: "recipes" as const, id: recipe.id }, data: recipeToData(recipe) },
  ]);
  return written.ok ? ok(recipe.id) : err(written.error.code);
}
