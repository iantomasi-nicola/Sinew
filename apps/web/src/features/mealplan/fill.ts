import { addDays, autoPlan, stockLevel, type PlanRef, fillShares, fillTowardLimits, type AutoPlanError, type FillLimitsError, type FillLimitsInput, type FillLimitsResult, type FillShare, type IsoDate, type NutrientKey, type NutrientTarget, type PlanItem, type Result, err, ok } from "@sinew/domain";
import { stockSpec } from "../pantry/kitchen";
import { TARGET_OPTIONS, mondayOf, slotsOf, type Data } from "./mealplan";
import type { ViewKind } from "./url";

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
  const labels = slotsOf(data.plan);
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

/** The days the fill sheet is about: the whole week of the date, or the day itself. */
export function fillDays(view: ViewKind, date: IsoDate): readonly IsoDate[] {
  return view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(date), i)) : [date];
}

/** Whether a food or a recipe is made of something that is in the pantry today (a food in stock; a recipe with at least one ingredient in stock). */
export function inPantryToday(data: Data, today: IsoDate): (kind: "food" | "recipe", id: string) => boolean {
  const movements = data.movements ?? [];
  const inStock = new Set<string>();
  if (movements.length > 0) {
    for (const food of data.foods.values()) {
      const level = stockLevel(movements, stockSpec(food), today);
      if (level.ok && level.value.available.amount > 0) inStock.add(food.id);
    }
  }
  return (kind, id) => (kind === "food" ? inStock.has(id) : data.recipes.get(id)?.ingredients.some((i) => inStock.has(i.foodId)) === true);
}

/** The same, for a plan reference (free energy is never in the pantry). */
export function fromPantry(data: Data, today: IsoDate): (ref: PlanRef) => boolean {
  const has = inPantryToday(data, today);
  return (ref) => (ref.kind === "food" ? has("food", ref.foodId) : ref.kind === "recipe" ? has("recipe", ref.recipeId) : false);
}

/** How far back the plan is read for the share of each meal (4 weeks). */
export const SHARE_DAYS = 28;
/** Parts of the largest meal the domain fills (lunch and dinner: protein, carb, vegetable, fat). */
const PARTS_PER_MEAL = 4;

/** What the person can change in the proposal towards the limits. */
export interface LimitsChoices {
  /** Which proposal: 1 is the first, a bigger number is another one; the same number always gives the same proposal (reopening the sheet shows the same one). */
  readonly seed: number;
  /** The share of the day (percent) chosen for some meals, by label; the others follow the plan and the defaults. */
  readonly shares: Readonly<Record<string, number>>;
  /** True: what is in the pantry is not preferred (the person's choice, SNW-1012). */
  readonly ignorePantry?: boolean;
  /** Meals left empty by choice (SNW-941). */
  readonly skippedMeals?: readonly string[];
  /** The most consecutive days a food comes back (SNW-941). */
  readonly maxConsecutiveDays?: number;
}

/** What the domain needs to fill `days` (today and later) towards the limits, but the seed. `null` when no day is ahead. The meal optimiser asks the same question many times. */
export function limitsFillInput(days: readonly IsoDate[], data: Data, limits: Partial<Record<NutrientKey, NutrientTarget>>, today: IsoDate, newId: () => string, shares: LimitsChoices["shares"], options: Pick<LimitsChoices, "ignorePantry" | "skippedMeals" | "maxConsecutiveDays"> = {}): Omit<FillLimitsInput, "seed"> | null {
  const ahead = days.filter((d) => d >= today);
  const first = ahead[0];
  const last = ahead[ahead.length - 1];
  if (first === undefined || last === undefined) return null;
  const labels = slotsOf(data.plan);
  const meals = ahead.length * labels.length;
  return {
    days: ahead,
    slots: labels.filter((l) => options.skippedMeals?.includes(l) !== true),
    ...(options.maxConsecutiveDays === undefined ? {} : { maxConsecutiveDays: options.maxConsecutiveDays }),
    limits,
    foods: data.foods,
    recipes: data.recipes,
    plan: data.plan,
    newIds: Array.from({ length: meals * PARTS_PER_MEAL * (meals + 1) }, () => newId()),
    customShares: shares,
    // What is at home is preferred when two foods fit the same part; nothing is required of it.
    ...(options.ignorePantry === true || data.movements === undefined || data.movements.length === 0 ? {} : { pantry: { today, specs: [...data.foods.values()].map(stockSpec), movements: data.movements } }),
    ...marksInput(data),
    shareWindow: { from: addDays(first, -SHARE_DAYS), to: last },
    habits: { log: data.log, window: { from: addDays(today, -HABIT_DAYS), to: today } },
  };
}

/** The favourites and exclusions the person marked, as the domain takes them (only the sets that have something). */
function marksInput(data: Data): Pick<FillLimitsInput, "excludedFoods" | "excludedRecipes" | "favouriteFoods" | "favouriteRecipes"> {
  const m = data.marks;
  if (m === undefined) return {};
  return {
    ...(m.excludedFoods.size === 0 ? {} : { excludedFoods: [...m.excludedFoods] }),
    ...(m.excludedRecipes.size === 0 ? {} : { excludedRecipes: [...m.excludedRecipes] }),
    ...(m.favouriteFoods.size === 0 ? {} : { favouriteFoods: [...m.favouriteFoods] }),
    ...(m.favouriteRecipes.size === 0 ? {} : { favouriteRecipes: [...m.favouriteRecipes] }),
  };
}

/**
 * The empty meals of `days` (today and later) filled towards the person's limits: foods and recipes with a meal role, portions
 * inside their range, no maximum ever passed. Pure: the ids come from the caller's `newId` (enough for every round the domain may
 * take). `null` when no day is ahead.
 */
export function proposeFillToLimits(
  days: readonly IsoDate[],
  data: Data,
  limits: Partial<Record<NutrientKey, NutrientTarget>>,
  today: IsoDate,
  newId: () => string,
  choices: LimitsChoices,
): Result<FillLimitsResult | null, FillLimitsError> {
  const input = limitsFillInput(days, data, limits, today, newId, choices.shares, choices);
  return input === null ? ok(null) : fillTowardLimits({ ...input, seed: choices.seed });
}

/**
 * The share of the day each meal has today without the person's choice (the energy planned in the last weeks, or the default),
 * for the days ahead of the sheet: what the shares sheet shows beside each field. Same window as the proposal.
 */
export function ownShares(days: readonly IsoDate[], data: Data, today: IsoDate): readonly FillShare[] {
  const ahead = days.filter((d) => d >= today);
  const first = ahead[0] ?? today;
  const last = ahead[ahead.length - 1] ?? today;
  return fillShares(slotsOf(data.plan), data.plan, data.foods, data.recipes, { from: addDays(first, -SHARE_DAYS), to: last });
}
