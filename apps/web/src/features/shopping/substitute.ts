import { conversionFor, type Food, type IsoDate, type MealLogEntry, type PlanItem, type PlannedConsumption, type Recipe, type Unit } from "@sinew/domain";

/*
  «Sostituisci con…» on a row of the list. The list is DERIVED (plan + recipes + what was added by hand, minus the pantry), so
  replacing a product means changing what it is derived from, never the list itself. Two sources can be changed from here:
  what the person added by hand (a wish) and the plan items that are the food itself. A plan item that is a RECIPE is not
  rewritten (the ingredient lives in the recipe): it is counted, so the screen says so instead of staying silent.
  Pure: the screen turns the result into one atomic write and one undo.
*/

export interface Scope {
  /** What was added by hand for the food: always replaced. */
  readonly wishes: readonly PlannedConsumption[];
  /** The plan items in the window that are this food, not eaten yet and not locked: replaced only if the person says so. */
  readonly planItems: readonly PlanItem[];
  /** Plan items in the window that are locked: left alone. */
  readonly locked: number;
  /** Plan items in the window that use the food through a recipe: left alone. */
  readonly viaRecipes: number;
}

export interface ScopeInput {
  readonly foodId: string;
  /** The open wishes of the food (see `Kitchen.openWishes`). */
  readonly wishes: readonly PlannedConsumption[];
  readonly plan: readonly PlanItem[];
  readonly recipes: readonly Recipe[];
  readonly log: readonly MealLogEntry[];
  readonly today: IsoDate;
  readonly until: IsoDate;
}

export function scopeOf(input: ScopeInput): Scope {
  const eaten = new Set(input.log.flatMap((entry) => (entry.plannedItemId === undefined ? [] : [entry.plannedItemId])));
  const usesInRecipe = new Set(input.recipes.filter((recipe) => recipe.ingredients.some((i) => i.foodId === input.foodId)).map((recipe) => recipe.id));
  const planItems: PlanItem[] = [];
  let locked = 0;
  let viaRecipes = 0;
  for (const item of input.plan) {
    if (item.day < input.today || item.day > input.until || eaten.has(item.id)) continue;
    // A planned treat has no food: there is nothing to replace in it.
    if (item.ref.kind === "free") continue;
    if (item.ref.kind === "recipe") {
      if (usesInRecipe.has(item.ref.recipeId)) viaRecipes += 1;
      continue;
    }
    if (item.ref.foodId !== input.foodId) continue;
    if (item.locked === true) locked += 1;
    else planItems.push(item);
  }
  return { wishes: input.wishes, planItems, locked, viaRecipes };
}

/** Nothing to rewrite from here: the row comes only from recipes or locked meals. */
export const isEmpty = (scope: Scope): boolean => scope.wishes.length === 0 && scope.planItems.length === 0;

/**
 * Can `to` stand where `from` was? The same basis (grams stay grams), and for every quantity in a piece or a pack the new food must
 * declare that size; otherwise the amount would mean something else.
 */
export function canReplace(from: Food, to: Food, scope: Scope): boolean {
  if (from.id === to.id || from.basis !== to.basis) return false;
  const units = new Set<Unit>([...scope.wishes.map((w) => w.quantity.unit), ...scope.planItems.flatMap((i) => (i.ref.kind === "food" ? [i.ref.quantity.unit] : []))]);
  return [...units].every((unit) => (unit !== "piece" && unit !== "pack") || conversionFor(to, unit) !== undefined);
}

export interface Rewritten {
  readonly wishes: readonly PlannedConsumption[];
  readonly planItems: readonly PlanItem[];
}

/** The records with the new food in place of the old one, same amounts and same ids (so the undo is writing the old ones back). */
export function rewritten(scope: Scope, to: Food, withPlan: boolean): Rewritten {
  return {
    wishes: scope.wishes.map((wish) => ({ ...wish, foodId: to.id })),
    planItems: withPlan ? scope.planItems.map((item) => (item.ref.kind === "food" ? { ...item, ref: { ...item.ref, foodId: to.id } } : item)) : [],
  };
}
