import { err, ok, scaleQuantity, type PlanError, type PlanRef, type Result } from "@sinew/domain";
import { suggestedQuantity, type Data } from "./mealplan";

/*
  The library beside the plan: the foods and recipes that can be carried into a meal. What a pick turns into is decided here, once,
  for the drag AND for the «+» link (the way that needs no dragging): the same entries either way.
*/

/** The drag type of a library row. */
export const LIBRARY_TYPE = "application/x-sinew-library";

export interface Pick {
  readonly kind: "food" | "recipe";
  readonly id: string;
}

/** `food:<id>` / `recipe:<id>`, as written in the URL and in the drag data. */
export const pickText = (pick: Pick): string => `${pick.kind}:${pick.id}`;

export function parsePick(text: string | null): Pick | null {
  if (text === null) return null;
  const at = text.indexOf(":");
  const kind = text.slice(0, at);
  const id = text.slice(at + 1);
  return (kind === "food" || kind === "recipe") && id !== "" ? { kind, id } : null;
}

/**
 * A food is one entry with the quantity the person used last (or 100 g/ml). A recipe is its INGREDIENTS, each in the amount
 * for ONE serving of the recipe (the recipe's own dose, scaled by 1/servings), so the meal can be adjusted entry by entry.
 */
export function refsOfPick(pick: Pick, data: Data): Result<readonly PlanRef[], PlanError> {
  if (pick.kind === "food") {
    const food = data.foods.get(pick.id);
    if (food === undefined) return err("unknown-food");
    return ok([{ kind: "food", foodId: food.id, quantity: suggestedQuantity(food, data.plan, data.log) }]);
  }
  const recipe = data.recipes.get(pick.id);
  if (recipe === undefined) return err("unknown-recipe");
  const refs: PlanRef[] = [];
  for (const ingredient of recipe.ingredients) {
    const quantity = scaleQuantity(ingredient.quantity, 1 / recipe.servings);
    if (!quantity.ok) return err("out-of-range");
    refs.push({ kind: "food", foodId: ingredient.foodId, quantity: quantity.value });
  }
  return ok(refs);
}


/** What narrows the library beside the week: only the favourites, only what is in the pantry today (SNW-602). Both together keep what is both. */
export interface LibraryFilters {
  readonly favourites: boolean;
  readonly pantry: boolean;
}

/** Keeps the picks the filters allow; with no filter on, everything stays and the order is untouched. */
export function filterPicks<T extends { readonly id: string }>(items: readonly T[], kind: Pick["kind"], filters: LibraryFilters, data: Data, inPantry: (pick: Pick) => boolean): readonly T[] {
  const favourites = kind === "food" ? data.marks?.favouriteFoods : data.marks?.favouriteRecipes;
  return items.filter((item) => (!filters.favourites || favourites?.has(item.id) === true) && (!filters.pantry || inPantry({ kind, id: item.id })));
}
