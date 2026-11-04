import { addDays, autoPlan, type AutoPlanError, type IsoDate, type PlanItem, type Result, err, ok } from "@sinew/domain";
import { DEFAULT_SLOTS, TARGET_OPTIONS, slotsOf, type Data } from "./mealplan";

/*
  «Fill the gaps» from the person's HABITS: the empty meals of the days ahead get what was usually logged in that meal (same weekday
  first, otherwise the most frequent combination), in the usual amount. No calculation, no target is aimed at: the proposal only
  repeats what was eaten. It is a PROPOSAL: nothing is written until each entry is accepted.

  Filling to hit the day's limits needs a role per food (protein, carb, vegetable…) and a portion range per food, which Sinew does
  not store yet (backlog SNW-601): this file does only the part that needs neither.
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
