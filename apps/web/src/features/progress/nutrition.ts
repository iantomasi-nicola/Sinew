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
