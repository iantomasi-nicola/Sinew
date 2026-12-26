import { FILL_PREFERENCES_COLLECTION, FOOD_MARKS_COLLECTION, marksFromRecords, type FillPreferencesLookup, findFillPreferences, findNutritionTargets, foodFromData, foodPriceFromData, mealLogFromData, NUTRITION_TARGETS_COLLECTION, type NutritionTargetsLookup, movementFromData, planItemFromData, recipeFromData } from "@sinew/data";
import { useMemo } from "react";
import { useCollection, type CollectionState } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { currentPrices, sanitizeLedger } from "../pantry/kitchen";
import { readRows, type Unreadable } from "../pantry/read";
import type { Data } from "./mealplan";

export type MealPlanState =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly data: Data; readonly targets: NutritionTargetsLookup; readonly fillPreferences: FillPreferencesLookup; readonly unreadable: readonly Unreadable[] };

/** The plan, the meal log, the foods and recipes and the person's limits, live: read again after every local write and every sync. Rows a bridge refuses are set aside and reported. */
export function useMealPlan(runtime: AppRuntime): MealPlanState {
  const foods = useCollection(runtime, "foods");
  const recipes = useCollection(runtime, "recipes");
  const plan = useCollection(runtime, "plan_items");
  const log = useCollection(runtime, "meal_log");
  const prices = useCollection(runtime, "food_prices");
  const targets = useCollection(runtime, NUTRITION_TARGETS_COLLECTION);
  const preferences = useCollection(runtime, FILL_PREFERENCES_COLLECTION);
  const stock = useCollection(runtime, "stock_movements");
  const marks = useCollection(runtime, FOOD_MARKS_COLLECTION);

  return useMemo<MealPlanState>(() => {
    const all: readonly CollectionState[] = [foods, recipes, plan, log, prices, targets, preferences, stock, marks];
    for (const state of all) if (state.status === "failed") return { status: "failed", message: state.message };
    if (foods.status !== "ready" || recipes.status !== "ready" || plan.status !== "ready" || log.status !== "ready" || prices.status !== "ready" || targets.status !== "ready" || preferences.status !== "ready" || stock.status !== "ready" || marks.status !== "ready") return { status: "loading" };
    const f = readRows("foods", foods.records, foodFromData);
    const r = readRows("recipes", recipes.records, recipeFromData);
    const p = readRows("plan_items", plan.records, planItemFromData);
    const l = readRows("meal_log", log.records, mealLogFromData);
    const pr = readRows("food_prices", prices.records, foodPriceFromData);
    const sm = readRows("stock_movements", stock.records, movementFromData);
    return {
      status: "ready",
      data: { foods: new Map(f.items.map((x) => [x.id, x])), recipes: new Map(r.items.map((x) => [x.id, x])), plan: p.items, log: l.items, prices: currentPrices(pr.items), movements: sanitizeLedger(sm.items).movements, marks: marksFromRecords(marks.records) },
      targets: findNutritionTargets(targets.records),
      fillPreferences: findFillPreferences(preferences.records),
      unreadable: [...f.unreadable, ...r.unreadable, ...p.unreadable, ...l.unreadable, ...pr.unreadable, ...sm.unreadable],
    };
  }, [foods, recipes, plan, log, prices, targets, preferences, stock, marks]);
}
