import { proteinTarget } from "@sinew/science";
import { addDays, dietReport, type CheckinError, type DietReport, type Food, type IsoDate, type MealLogEntry, type Recipe, type Result } from "@sinew/domain";

/** Below this share of known energy an average is shown as incomplete (an engineering choice, stated on screen). */
export const MIN_COVERAGE = 0.8;

/**
 * What was actually eaten over the last `days` days: the domain's own diet report over the meal log (the plan does not
 * count, and a day without entries is "not recorded", not a day of zero).
 */
export function nutritionSummary(
  entries: readonly MealLogEntry[],
  foods: ReadonlyMap<string, Food>,
  recipes: ReadonlyMap<string, Recipe>,
  today: IsoDate,
  days: number,
): Result<DietReport, CheckinError> {
  return dietReport([], entries, addDays(today, -(days - 1)), today, foods, recipes, undefined, { minimumCoverage: MIN_COVERAGE });
}

/**
 * The protein reference of SCI-NU-01 for the weight trend, or `null` when there is none to show: no weight yet, or the person's
 * energy goal is below their need (the registry shows no protein number in a deficit).
 */
export function proteinReference(weightKg: number | null, energyOffsetKcal: number | undefined): { readonly perDay: number; readonly low: number; readonly high: number } | null {
  if (weightKg === null) return null;
  const made = proteinTarget({ weightKg, inCalorieDeficit: energyOffsetKcal !== undefined && energyOffsetKcal < 0 });
  if (made.status !== "ok" || made.value.status !== "shown") return null;
  return { perDay: made.value.perDay.value, low: made.value.interval.low, high: made.value.interval.high };
}
