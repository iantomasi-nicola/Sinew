import { clearDay, clearMeal, type IsoDate, type MealLogEntry, type PlanItem } from "@sinew/domain";
import type { MealPlace } from "./clipboard";

/*
  The quick removals of the Meal Plan (swipe, Delete, «Svuota»), pure. The rule, stated on screen: what is already EATEN is a fact and
  what is LOCKED was protected by the person, so neither is ever removed in a sweep or by a gesture; they stay and the message says how
  many. Removing one eaten entry is done from its own sheet, where it is explained.
*/

/** The ids of the plan items that have a log entry pointing at them (eaten, in whole or in part). */
export function eatenIds(log: readonly MealLogEntry[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const entry of log) if (entry.plannedItemId !== undefined) ids.add(entry.plannedItemId);
  return ids;
}

/** Why one entry cannot be taken away with a gesture; `null` when it can. */
export function whyKept(item: PlanItem, eaten: ReadonlySet<string>): "locked" | "eaten" | null {
  if (item.locked === true) return "locked";
  return eaten.has(item.id) ? "eaten" : null;
}

export interface Sweep {
  readonly items: readonly PlanItem[];
  /** How many entries went. */
  readonly removed: number;
  /** How many entries of that meal or day stayed (eaten or locked). */
  readonly kept: number;
}

export function sweepMeal(plan: readonly PlanItem[], place: MealPlace, eaten: ReadonlySet<string>): Sweep {
  const swept = clearMeal(plan, place, eaten);
  return { items: swept.items, removed: plan.length - swept.items.length, kept: swept.kept.length };
}

export function sweepDay(plan: readonly PlanItem[], day: IsoDate, eaten: ReadonlySet<string>): Sweep {
  const items = clearDay(plan, day, eaten);
  return { items, removed: plan.length - items.length, kept: items.filter((i) => i.day === day).length };
}
