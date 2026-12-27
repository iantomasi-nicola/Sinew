import { lastDays, usualAt, type IsoDate, type MealLogEntry } from "@sinew/domain";
import type { OtherMeal } from "./actions";
import type { Data } from "./mealplan";
import { slotAt } from "./slotAt";

/*
  «What I usually eat around now» (D3). Apart from `mealplan.ts` on purpose: only the off-plan sheet reads it, and what the first visit
  does not need must not weigh on it (budget in docs/PERFORMANCE.md).
*/

/**
 * The meals an hour of the day touches: those of the clock times from `margin` minutes before to `margin` minutes after
 * (`minutes` since midnight, the day wraps). The log keeps the meal and not the minute, so «around that hour» can only be said in meals.
 */
export function slotsNear(minutes: number, margin = 90): readonly string[] {
  const found: string[] = [];
  for (let at = minutes - margin; at <= minutes + margin; at += 30) {
    const slot = slotAt(Math.floor((((at % 1440) + 1440) % 1440) / 60));
    if (!found.includes(slot)) found.push(slot);
  }
  return found;
}

/** Days of log that tell what the person usually eats at an hour, and the times it must have been logged for it to be a habit. */
export const USUAL_DAYS = 60;
export const USUAL_MIN = 3;

/** The food or recipe the person usually eats around this hour, ready to be logged with one tap in the amount they usually eat. */
export interface UsualNow {
  readonly meal: Extract<OtherMeal, { kind: "ref" }>;
  readonly name: string;
  /** How many times it was logged in those meals in the last `USUAL_DAYS` days. */
  readonly count: number;
}

/**
 * «What I usually eat around now» (D3): the food or recipe logged most often in the meals that `minutes` since midnight touch
 * (±90 min), over the last 60 days up to `today`, in the amount usually eaten. `null` below 3 times, or when the food or recipe is gone.
 * Pure: it reads the log and writes nothing; the log keeps the meal, not the minute, so the hour is read as meals (`slotsNear`).
 */
export function usualNow(log: readonly MealLogEntry[], data: Pick<Data, "foods" | "recipes">, today: IsoDate, minutes: number): UsualNow | null {
  const window = lastDays(today, USUAL_DAYS);
  if (!window.ok) return null;
  const found = usualAt(log, slotsNear(minutes), window.value, USUAL_MIN);
  if (!found.ok || found.value === null) return null;
  const ref = found.value.ref;
  const name = ref.kind === "food" ? data.foods.get(ref.foodId)?.name : data.recipes.get(ref.recipeId)?.name;
  return name === undefined ? null : { meal: { kind: "ref", ref }, name, count: found.value.entries };
}
