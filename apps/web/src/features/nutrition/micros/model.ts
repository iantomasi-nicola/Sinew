import { ATHLETE_PROFILE_ID, FOOD_MICROS_COLLECTION, findAthleteProfile, foodFromData, foodMicrosFromData, mealLogFromData, PROFILE_COLLECTION, recipeFromData, type StoredRecord } from "@sinew/data";
import { athleteAgeOn, MICRO_UNITS, microVerdict, type Food, type FoodMicros, type IsoDate, type MealLogEntry, type MicroIntake, type MicroKey, type MicroReport, type MicroVerdict, type Recipe } from "@sinew/domain";
import { microReferences, type MicroReferenceValue } from "@sinew/science";
import { useMemo } from "react";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import type { Format } from "../../pantry/format";
import { readRows } from "../../pantry/read";

export interface MicroData {
  readonly foods: ReadonlyMap<string, Food>;
  readonly recipes: ReadonlyMap<string, Recipe>;
  readonly meals: readonly MealLogEntry[];
  /** Logged meals the bridge refused: left out of every figure, and said. */
  readonly unreadableMeals: number;
  readonly micros: ReadonlyMap<string, FoodMicros>;
  readonly profile: readonly StoredRecord[];
}

export type MicroState = { readonly status: "loading" } | { readonly status: "failed"; readonly message: string } | { readonly status: "ready"; readonly data: MicroData };

export function useMicroData(runtime: AppRuntime): MicroState {
  const foods = useCollection(runtime, "foods");
  const recipes = useCollection(runtime, "recipes");
  const meals = useCollection(runtime, "meal_log");
  const micros = useCollection(runtime, FOOD_MICROS_COLLECTION);
  const profile = useCollection(runtime, PROFILE_COLLECTION);
  return useMemo<MicroState>(() => {
    for (const s of [foods, recipes, meals, micros, profile]) if (s.status === "failed") return { status: "failed", message: s.message };
    if (foods.status !== "ready" || recipes.status !== "ready" || meals.status !== "ready" || micros.status !== "ready" || profile.status !== "ready") return { status: "loading" };
    const meal = readRows("meal_log", meals.records, mealLogFromData);
    return {
      status: "ready",
      data: {
        foods: new Map(readRows("foods", foods.records, foodFromData).items.map((f) => [f.id, f])),
        recipes: new Map(readRows("recipes", recipes.records, recipeFromData).items.map((r) => [r.id, r])),
        meals: meal.items,
        unreadableMeals: meal.unreadable.length,
        micros: new Map(readRows(FOOD_MICROS_COLLECTION, micros.records, foodMicrosFromData).items.map((m) => [m.foodId, m])),
        profile: profile.records.filter((r) => r.id === ATHLETE_PROFILE_ID),
      },
    };
  }, [foods, recipes, meals, micros, profile]);
}

/** The references of this person, or why there are none. */
export type References = { readonly kind: "ok"; readonly byKey: ReadonlyMap<MicroKey, MicroReferenceValue> } | { readonly kind: "profile" | "minor" };

export function referencesFor(profile: readonly StoredRecord[], today: IsoDate): References {
  const found = findAthleteProfile(profile);
  if (found.status !== "ok" || found.profile.sex === null) return { kind: "profile" };
  const age = athleteAgeOn(found.profile, today);
  if (!age.ok || age.value === null) return { kind: "profile" };
  const made = microReferences({ sex: found.profile.sex.value, minYears: age.value.minYears, maxYears: age.value.maxYears });
  return made.status === "ok" ? { kind: "ok", byKey: new Map(made.value.map((r) => [r.key, r])) } : { kind: "minor" };
}

/** The order of the groups on screen: what deserves attention first, what cannot be judged last. */
export const VERDICTS: readonly MicroVerdict[] = ["above-upper", "below", "partly", "reached", "unknown"];

export function byVerdict(report: MicroReport, references: ReadonlyMap<MicroKey, MicroReferenceValue>): ReadonlyMap<MicroVerdict, readonly MicroIntake[]> {
  const out = new Map<MicroVerdict, MicroIntake[]>();
  for (const intake of report.intakes) {
    const reference = references.get(intake.key);
    const verdict = reference === undefined ? "unknown" : microVerdict(intake, reference);
    out.set(verdict, [...(out.get(verdict) ?? []), intake]);
  }
  return out;
}

/** «12,5 mg»: three significant digits are already more than these data hold. */
export function microAmount(format: Format, key: MicroKey, value: number): string {
  return `${format.number(value, value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${MICRO_UNITS[key]}`;
}
