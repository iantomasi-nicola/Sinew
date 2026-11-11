import { addDays, autoPlan, fillTowardLimits, type AutoPlanError, type FillLimitsError, type FillLimitsResult, type IsoDate, type NutrientKey, type NutrientTarget, type PlanItem, type Result, err, ok } from "@sinew/domain";
import { DEFAULT_SLOTS, TARGET_OPTIONS, slotsOf, type Data } from "./mealplan";

/*
  «Fill the gaps» from the person's HABITS: the empty meals of the days ahead get what was usually logged in that meal (same weekday
  first, otherwise the most frequent combination), in the usual amount. No calculation, no target is aimed at: the proposal only
  repeats what was eaten. It is a PROPOSAL: nothing is written until each entry is accepted.

  «Towards the day's limits» (SNW-601) is the domain's `fillTowardLimits`: foods with a meal role, portioned inside their range
  towards the limits, never above a maximum. Both are proposals the sheet shows entry by entry before anything is written.
*/

/** How far back the habits are read (8 weeks): long enough for a weekly rhythm, short enough to follow a changed diet. */
export const HABIT_DAYS = 56;
/** Most entries one meal can be filled with; ids for this many per meal are made up front (spare ones are simply not used). */
const PER_MEAL = 8;

export interface FillProposal {
  readonly entries: readonly PlanItem[];
  /** Meals that are empty and have no habit to repeat. */
  readonly unfilled: readonly { readonly day: IsoDate; readonly slot: string }[];
  /** How many logged entries the habits are read from; 0 means there is nothing to propose from. */
  readonly basis: number;
}

/** The empty meals of `days` (today and later) filled from the habits of the last `HABIT_DAYS` days. Pure: the ids come from the caller's `newId`. */
export function proposeFill(days: readonly IsoDate[], data: Data, today: IsoDate, newId: () => string): Result<FillProposal, AutoPlanError> {
  const ahead = days.filter((d) => d >= today);
  if (ahead.length === 0) return ok({ entries: [], unfilled: [], basis: 0 });
  const window = { from: addDays(today, -HABIT_DAYS), to: today };
  const basis = data.log.filter((e) => e.day >= window.from && e.day <= window.to).length;
  const labels = [...new Set([...DEFAULT_SLOTS, ...slotsOf(data.plan)])];
  const newIds = Array.from({ length: ahead.length * labels.length * PER_MEAL }, () => newId());
  const planned = autoPlan({
    days: ahead,
    // The shares and parts only matter when aiming at targets; the contract asks for them, so every meal gets an equal share and one part.
    slots: labels.map((slot) => ({ slot, share: 1, parts: [{ roles: ["P"] }] })),
    targets: {},
    targetOptions: TARGET_OPTIONS,
    foods: data.foods,
    recipes: data.recipes,
    candidates: [],
    existing: data.plan,
    mode: "fill",
    source: "habits",
    newIds,
    seed: 1,
    rounding: { step: 1, servingsStep: 0.5 },
    variety: { maxPerDay: labels.length * PER_MEAL, maxConsecutiveDays: 7 },
    eaten: data.log.flatMap((e) => (e.plannedItemId === undefined ? [] : [e.plannedItemId])),
    habits: { log: data.log, window },
  });
  if (!planned.ok) return err(planned.error);
  const added = new Set(planned.value.report.added);
  return ok({
    entries: planned.value.items.filter((i) => added.has(i.id)),
    unfilled: planned.value.report.days.flatMap((d) => d.unfilled.map((u) => ({ day: d.day, slot: u.slot }))),
    basis,
  });
}

/** How far back the plan is read for the share of each meal (4 weeks). */
export const SHARE_DAYS = 28;
/** Parts of the largest meal the domain fills (lunch and dinner: protein, carb, vegetable, fat). */
const PARTS_PER_MEAL = 4;
/** The seed of the filling: fixed, so the same plan always gets the same proposal (and reopening the sheet shows the same one). */
const LIMITS_SEED = 1;

/**
 * The empty meals of `days` (today and later) filled towards the person's limits: foods with a meal role, portions inside their
 * range, no maximum ever passed. Pure: the ids come from the caller's `newId` (enough for every round the domain may take).
 * `null` when no day is ahead.
 */
export function proposeFillToLimits(
  days: readonly IsoDate[],
  data: Data,
  limits: Partial<Record<NutrientKey, NutrientTarget>>,
  today: IsoDate,
  newId: () => string,
): Result<FillLimitsResult | null, FillLimitsError> {
  const ahead = days.filter((d) => d >= today);
  const first = ahead[0];
  const last = ahead[ahead.length - 1];
  if (first === undefined || last === undefined) return ok(null);
  const labels = [...new Set([...DEFAULT_SLOTS, ...slotsOf(data.plan)])];
  const meals = ahead.length * labels.length;
  const newIds = Array.from({ length: meals * PARTS_PER_MEAL * (meals + 1) }, () => newId());
  return fillTowardLimits({
    days: ahead,
    slots: labels,
    limits,
    foods: data.foods,
    recipes: data.recipes,
    plan: data.plan,
    newIds,
    seed: LIMITS_SEED,
    shareWindow: { from: addDays(first, -SHARE_DAYS), to: last },
    habits: { log: data.log, window: { from: addDays(today, -HABIT_DAYS), to: today } },
  });
}
