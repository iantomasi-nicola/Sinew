import { addDays, daysBetween, type IsoDate } from "./calendar";
import { isFoodEntry, type FoodLogEntry, type MealLogEntry } from "./checkin";
import type { PlanRef } from "./mealplan";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import { err, ok, type Result } from "./result";

/**
 * What the athlete usually eats, read from the meal log. Nothing is invented: every figure is a count or an amount
 * the athlete really logged. Used to pre-fill ("open the app less") and for the most-used report. Pure, never writes.
 */

export type HabitError = "invalid-window" | "invalid-limit";

export type HabitWindow = Readonly<{ from: IsoDate; to: IsoDate }>;

/** How often one food or recipe was logged in a window. */
export type HabitFrequency = Readonly<{
  kind: "food" | "recipe";
  /** `foodId` or `recipeId`. */
  id: string;
  /** Times it appears in the log. */
  entries: number;
  /** Different days it appears on. */
  days: number;
  lastDay: IsoDate;
}>;

/** What to suggest for one slot: the ref a typical entry would have. */
export type HabitSuggestion = Readonly<{ ref: PlanRef; entries: number; lastDay: IsoDate }>;

const keyOf = (ref: PlanRef): string => (ref.kind === "food" ? `food:${ref.foodId}` : `recipe:${ref.recipeId}`);
const idOf = (ref: PlanRef): string => (ref.kind === "food" ? ref.foodId : ref.recipeId);

/** Habits are about foods and recipes: free energy has nothing to suggest back. */
function inWindow(log: readonly MealLogEntry[], window: HabitWindow): Result<FoodLogEntry[], HabitError> {
  if (daysBetween(window.from, window.to) < 0) return err("invalid-window");
  return ok(log.filter(isFoodEntry).filter((e) => e.day >= window.from && e.day <= window.to));
}

/** Most used first; ties by the latest day, then by key so the order never depends on the input order. */
export function habitFrequencies(log: readonly MealLogEntry[], window: HabitWindow): Result<HabitFrequency[], HabitError> {
  const entries = inWindow(log, window);
  if (!entries.ok) return entries;
  const groups = new Map<string, { kind: "food" | "recipe"; id: string; entries: number; days: Set<IsoDate>; lastDay: IsoDate }>();
  for (const e of entries.value) {
    const key = keyOf(e.ref);
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { kind: e.ref.kind, id: idOf(e.ref), entries: 1, days: new Set([e.day]), lastDay: e.day });
    else {
      g.entries += 1;
      g.days.add(e.day);
      if (e.day > g.lastDay) g.lastDay = e.day;
    }
  }
  const rows: HabitFrequency[] = [...groups.entries()]
    .sort(([ka, a], [kb, b]) => b.entries - a.entries || (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : 0) || (ka < kb ? -1 : ka > kb ? 1 : 0))
    .map(([, g]) => ({ kind: g.kind, id: g.id, entries: g.entries, days: g.days.size, lastDay: g.lastDay }));
  return ok(rows);
}

/** The value in the middle of a sorted copy; for an even count the lower one, so it is always an amount the athlete really used. */
function lowerMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[(sorted.length - 1) >> 1] ?? 0;
}

/**
 * The refs most often logged for `slot` in the window, most frequent first, at most `limit`. A food comes with its
 * usual amount (the median of what was logged, in the unit used most often); a recipe with its usual servings.
 */
export function habitsForSlot(log: readonly MealLogEntry[], slot: string, window: HabitWindow, limit: number): Result<HabitSuggestion[], HabitError> {
  if (!Number.isInteger(limit) || limit < 1) return err("invalid-limit");
  const entries = inWindow(log, window);
  if (!entries.ok) return entries;
  const wanted = slot.trim().toLowerCase();
  const groups = new Map<string, { sample: PlanRef; refs: PlanRef[]; lastDay: IsoDate }>();
  for (const e of entries.value) {
    if (e.slot.trim().toLowerCase() !== wanted) continue;
    const key = keyOf(e.ref);
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { sample: e.ref, refs: [e.ref], lastDay: e.day });
    else {
      g.refs.push(e.ref);
      if (e.day > g.lastDay) g.lastDay = e.day;
    }
  }
  const out: HabitSuggestion[] = [];
  for (const [, g] of [...groups.entries()].sort(([ka, a], [kb, b]) => b.refs.length - a.refs.length || (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : 0) || (ka < kb ? -1 : ka > kb ? 1 : 0))) {
    const ref = usual(g.refs);
    if (ref !== null) out.push({ ref, entries: g.refs.length, lastDay: g.lastDay });
    if (out.length === limit) break;
  }
  return ok(out);
}

function usual(refs: readonly PlanRef[]): PlanRef | null {
  const first = refs[0];
  if (first === undefined) return null;
  if (first.kind === "recipe") {
    const servings = lowerMedian(refs.flatMap((r) => (r.kind === "recipe" ? [r.servings] : [])));
    return { kind: "recipe", recipeId: first.recipeId, servings };
  }
  const quantities = refs.flatMap((r) => (r.kind === "food" ? [r.quantity] : []));
  const byUnit = new Map<Unit, Quantity[]>();
  for (const q of quantities) byUnit.set(q.unit, [...(byUnit.get(q.unit) ?? []), q]);
  let best: Quantity[] = [];
  for (const [, list] of [...byUnit.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) if (list.length > best.length) best = list;
  const unit = best[0]?.unit;
  if (unit === undefined) return null;
  const made = createQuantity(lowerMedian(best.map((q) => q.amount)), unit);
  return made.ok ? { kind: "food", foodId: first.foodId, quantity: made.value } : null;
}

/** The last `days` days ending at `today` (inclusive), as a window. */
export function lastDays(today: IsoDate, days: number): Result<HabitWindow, HabitError> {
  if (!Number.isInteger(days) || days < 1) return err("invalid-window");
  return ok({ from: addDays(today, -(days - 1)), to: today });
}
