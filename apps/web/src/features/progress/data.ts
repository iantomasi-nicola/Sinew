import { findNutritionTargets, foodFromData, mealLogFromData, NUTRITION_TARGETS_COLLECTION, type NutritionTargetsLookup, recipeFromData, type StoredRecord } from "@sinew/data";
import type { Food, MealLogEntry, Recipe } from "@sinew/domain";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection, type CollectionState } from "../../data/useCollection";
import { readWeighIns, WEIGH_INS, type WeighInRow } from "../checkin/records";
import { PROFILE_COLLECTION, readProfile, type ProfileRead } from "./profile";

/** Everything the progress and energy screens read, already through the bridges. Unreadable records are counted, not hidden. */
export interface BodyData {
  readonly weighIns: readonly WeighInRow[];
  readonly meals: readonly MealLogEntry[];
  readonly foods: ReadonlyMap<string, Food>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  readonly profile: ProfileRead;
  /** The daily limits (the single record the Meal Plan also reads): the only kcal target. */
  readonly targets: NutritionTargetsLookup;
  /** Records of these collections that did not pass their bridge. */
  readonly rejected: number;
}

export type BodyState =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly data: BodyData };

function readAll<T>(records: readonly StoredRecord[], bridge: (data: unknown) => { readonly ok: true; readonly value: T } | { readonly ok: false }): { readonly values: T[]; readonly rejected: number } {
  const values: T[] = [];
  let rejected = 0;
  for (const record of records) {
    const made = bridge(record.data);
    if (made.ok) values.push(made.value);
    else rejected += 1;
  }
  return { values, rejected };
}

export function useBodyData(runtime: AppRuntime): BodyState {
  const weighIns = useCollection(runtime, WEIGH_INS);
  const meals = useCollection(runtime, "meal_log");
  const foods = useCollection(runtime, "foods");
  const recipes = useCollection(runtime, "recipes");
  const profile = useCollection(runtime, PROFILE_COLLECTION);
  const targets = useCollection(runtime, NUTRITION_TARGETS_COLLECTION);
  return useMemo<BodyState>(() => {
    const all: readonly CollectionState[] = [weighIns, meals, foods, recipes, profile, targets];
    const failed = all.find((s) => s.status === "failed");
    if (failed !== undefined) return { status: "failed", message: failed.message };
    if (weighIns.status !== "ready" || meals.status !== "ready" || foods.status !== "ready" || recipes.status !== "ready" || profile.status !== "ready" || targets.status !== "ready") return { status: "loading" };
    const w = readWeighIns(weighIns.records);
    const m = readAll(meals.records, mealLogFromData);
    const f = readAll(foods.records, foodFromData);
    const r = readAll(recipes.records, recipeFromData);
    return {
      status: "ready",
      data: {
        weighIns: w.rows,
        meals: m.values,
        foods: new Map(f.values.map((food) => [food.id, food])),
        recipes: new Map(r.values.map((recipe) => [recipe.id, recipe])),
        profile: readProfile(profile.records),
        targets: findNutritionTargets(targets.records),
        rejected: w.rejected + m.rejected + f.rejected + r.rejected,
      },
    };
  }, [weighIns, meals, foods, recipes, profile, targets]);
}
