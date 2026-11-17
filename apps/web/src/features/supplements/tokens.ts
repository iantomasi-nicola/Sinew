import { SUPPLEMENT_MEAL_TOKENS, type SupplementMealToken } from "@sinew/domain";

/** True for the time tokens tied to a meal («~l+»); a clock time (`08:00`) is not one. */
export const isMealToken = (slot: string): slot is SupplementMealToken => (SUPPLEMENT_MEAL_TOKENS as readonly string[]).includes(slot);

/** The way a time token is written: a clock time as it is, a meal moment by its name. */
export function slotText(slot: string, name: (token: SupplementMealToken) => string): string {
  return isMealToken(slot) ? name(slot) : slot;
}
