import type { NutritionLimits, NutritionTargetKey } from "@sinew/data";
import { dayTotals, logDayTotals, type IsoDate, type NutrientKey } from "@sinew/domain";
import type { Data, DayModel, Figure, Figures } from "./mealplan";

/*
  The diary of one day: what the person ATE (the log, never the plan) against the daily limits they set. PURE: the verdicts
  («over», «within», «under») are the ones the meal plan model already computed with the domain's target deltas, so no formula
  is added here; this file only decides what a bar shows. The plan is a reference elsewhere, never what a bar measures.
  A missing limit is «none» (never 0), nothing logged is «empty» (never a day of zero), a datum that is unknown stays «unknown».
*/

/** Why a bar looks the way it does. */
export type BarState = "none" | "empty" | "unknown" | "under" | "within" | "over";

export interface DiaryBar {
  readonly key: NutritionTargetKey;
  /** What was eaten; `null` when nothing was logged or the datum is unknown (see `state`). */
  readonly eaten: Figure | null;
  /** The number the bar is measured against: the maximum when there is one, otherwise the minimum; `null` without a limit. */
  readonly goal: number | null;
  /** Whether `goal` is a ceiling or a floor (a floor reached is never «over»). */
  readonly goalKind: "max" | "min" | null;
  /** How full the bar is, 0..1 (what is eaten beyond the goal is the `over` amount, not a longer bar). */
  readonly share: number;
  /** Positive amount above the maximum; `null` unless `state` is «over». */
  readonly over: number | null;
  /** What is left to reach the goal (a ceiling: room left; a floor: still to eat); `null` when over, reached, unknown or without a goal. */
  readonly left: number | null;
  readonly state: BarState;
}

const KEYS: readonly NutritionTargetKey[] = ["kcal", "carbs", "protein", "fat"];

/** The one number a limit is drawn against, and what kind it is. */
export function goalOf(limit: NutritionLimits[NutritionTargetKey]): { readonly goal: number; readonly kind: "max" | "min" } | null {
  if (limit === undefined) return null;
  if (limit.max !== undefined) return { goal: limit.max, kind: "max" };
  if (limit.min !== undefined) return { goal: limit.min, kind: "min" };
  return null;
}

/** The four bars of a day: energy first, then the macros in the order carbohydrates, proteins, fats. */
export function diaryBars(model: DayModel, targets: NutritionLimits): readonly DiaryBar[] {
  return KEYS.map((key): DiaryBar => {
    const goal = goalOf(targets[key]);
    const eaten = model.consumed === null ? null : model.consumed[key];
    const base = { key, eaten, goal: goal?.goal ?? null, goalKind: goal?.kind ?? null, share: 0, over: null, left: null } as const;
    if (goal === null) return { ...base, state: "none" };
    if (model.consumed === null) return { ...base, state: "empty" };
    if (eaten === null) return { ...base, state: "unknown" };
    const delta = model.eatenDeltas[key];
    const share = goal.goal > 0 ? Math.min(1, eaten.amount / goal.goal) : 0;
    if (delta === undefined || delta.status === "unknown") return { ...base, share, state: "unknown" };
    if (delta.status === "over") return { ...base, share: 1, over: delta.amount !== null && delta.amount > 0 ? delta.amount : null, state: "over" };
    const left = Math.max(0, goal.goal - eaten.amount);
    return { ...base, share, left: left > 0 ? left : null, state: delta.status === "under" ? "under" : "within" };
  });
}

/** True when at least one bar is past a ceiling: the day says so once, in words. */
export const anyOver = (bars: readonly DiaryBar[]): boolean => bars.some((bar) => bar.state === "over");

/** The nutrients beyond the four of the bars, shown only in the «Dettagli» view. */
export const DETAIL_KEYS = ["fibre", "sugars", "saturated", "salt"] as const satisfies readonly NutrientKey[];
export type DetailKey = (typeof DETAIL_KEYS)[number];

export interface DetailFigure {
  readonly key: DetailKey;
  /** `null` when no food eaten that day has the datum (unknown, never 0); `partial` when only some do (a lower bound). */
  readonly eaten: Figure | null;
}

/** What was eaten of the extra nutrients, from the same day totals the bars use; empty when nothing was logged that day. */
export function detailFigures(day: IsoDate, data: Pick<Data, "foods" | "recipes" | "log">): readonly DetailFigure[] {
  const logged = data.log.filter((entry) => entry.day === day);
  if (logged.length === 0) return [];
  const totals = logDayTotals(logged, day, data.foods, data.recipes);
  if (!totals.ok) return [];
  return DETAIL_KEYS.map((key) => {
    const total = totals.value.nutrients[key];
    return { key, eaten: total.coverage === 0 ? null : { amount: total.total, partial: total.coverage < 1 } };
  });
}

/** What was eaten in one meal of the day (the log entries of that slot), like the day's own consumed figures; `null` when nothing was logged in it. */
export function eatenInSlot(day: IsoDate, slot: string, data: Pick<Data, "foods" | "recipes" | "log">): Figures | null {
  const logged = data.log.filter((entry) => entry.day === day && entry.slot === slot);
  if (logged.length === 0) return null;
  const totals = logDayTotals(logged, day, data.foods, data.recipes);
  if (!totals.ok) return null;
  const of = (key: NutritionTargetKey): Figure | null => {
    const total = totals.value.nutrients[key];
    return total.coverage === 0 ? null : { amount: total.total, partial: total.coverage < 1 };
  };
  return { kcal: of("kcal"), protein: of("protein"), carbs: of("carbs"), fat: of("fat") };
}

/** One row of the PLANNED block of the day's details: a macro or the fibre. */
export interface PlannedFigure {
  readonly key: "protein" | "carbs" | "fat" | "fibre";
  /** `null` when unknown (never 0); `partial` when only some of what is planned has the datum (a lower bound). */
  readonly planned: Figure | null;
}

/**
 * The planned macros and fibre of a day, for the «Dettagli» view (the energy is already said by the «Pianificato» line). With one planned meal
 * the macros are already on its own rows or total, so only the fibre (shown nowhere else) is returned, and only when it is known.
 */
export function plannedFigures(model: DayModel, data: Pick<Data, "foods" | "recipes">): readonly PlannedFigure[] {
  const usable = model.slots.map((slot) => slot.lines.filter((line) => !line.skipped && line.problem === null)).filter((lines) => lines.length > 0);
  if (usable.length === 0) return [];
  const totals = dayTotals(
    usable.flat().map((line) => line.item),
    model.day,
    data.foods,
    data.recipes,
  );
  if (!totals.ok) return [];
  const total = totals.value.nutrients.fibre;
  const fibre: PlannedFigure = { key: "fibre", planned: total.coverage === 0 ? null : { amount: total.total, partial: total.coverage < 1 } };
  if (usable.length < 2) return fibre.planned === null ? [] : [fibre];
  return [{ key: "protein", planned: model.planned.protein }, { key: "carbs", planned: model.planned.carbs }, { key: "fat", planned: model.planned.fat }, fibre];
}
