import { daysBetween, isIsoDate, weekdayIndex, type IsoDate } from "./calendar";
import { blank, createPlanItem, createPlanRef, type PlanError, type PlanItem, type PlanRef } from "./mealplan";
import { err, ok, type Result } from "./result";
import type { WeekTemplate } from "./weektemplate";

/**
 * A recurring meal: a meal the person eats on some days of the week, kept as a RULE. A rule never writes the plan: for a day it
 * only PROPOSES (`proposeRecurring`), and the person confirms with one tap (`itemsFromProposal`). Every function here is pure and
 * reads no clock: «today» and the new ids come from the caller.
 */
export type RecurringMeal = Readonly<{
  id: string;
  /** What the person calls it («Colazione del lavoro»). */
  name: string;
  /** The meal of the day it belongs to (the plan's free label). */
  slot: string;
  /** Days of the week, 0 (Monday) to 6 (Sunday), sorted, no repeats, at least one. */
  weekdays: readonly number[];
  /** What is eaten: at least one food, recipe or treat, with quantities. */
  refs: readonly PlanRef[];
  /** A paused rule proposes nothing. */
  paused: boolean;
  /** Days on which the person said «not this time»: that day is not proposed again. Old days are dropped by `pruneSkips`. */
  skipped: readonly IsoDate[];
}>;

export type RecurringInput = Readonly<{
  id: string;
  name: string;
  slot: string;
  weekdays: readonly number[];
  refs: readonly PlanRef[];
  paused?: boolean;
  skipped?: readonly IsoDate[];
}>;

export type RecurringError = PlanError | "invalid-name" | "invalid-weekdays" | "empty-refs" | "too-many-refs" | "invalid-skip";

export const MAX_RECURRING_NAME = 80;
export const MAX_RECURRING_REFS = 20;
/** How many «not this time» days a rule remembers; older ones are no longer needed. */
export const MAX_SKIPS = 60;
/** A skipped day is forgotten once it is this many days in the past (it can never be proposed again: proposals are for today on). */
export const SKIP_KEEP_DAYS = 14;

export function createRecurringMeal(input: RecurringInput): Result<RecurringMeal, RecurringError> {
  if (blank(input.id)) return err("invalid-id");
  if (blank(input.name) || input.name.trim().length > MAX_RECURRING_NAME) return err("invalid-name");
  if (blank(input.slot)) return err("invalid-slot");
  const days = [...new Set(input.weekdays)].sort((a, b) => a - b);
  if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return err("invalid-weekdays");
  if (input.refs.length === 0) return err("empty-refs");
  if (input.refs.length > MAX_RECURRING_REFS) return err("too-many-refs");
  const refs: PlanRef[] = [];
  for (const ref of input.refs) {
    const made = createPlanRef(ref);
    if (!made.ok) return made;
    refs.push(made.value);
  }
  const skipped = [...new Set(input.skipped ?? [])];
  if (skipped.some((d) => !isIsoDate(d))) return err("invalid-skip");
  skipped.sort();
  return ok(Object.freeze({
    id: input.id,
    name: input.name.trim(),
    slot: input.slot.trim(),
    weekdays: Object.freeze(days),
    refs: Object.freeze(refs),
    paused: input.paused === true,
    skipped: Object.freeze(skipped.slice(-MAX_SKIPS)),
  }));
}

/**
 * The meal `slot` of `day` as a recurring meal, made from what the plan holds there (an empty meal has nothing to repeat).
 * By default it repeats on the weekday of `day`.
 */
export function recurringFromMeal(
  plan: readonly PlanItem[],
  place: Readonly<{ day: IsoDate; slot: string }>,
  input: Readonly<{ id: string; name: string; weekdays?: readonly number[] }>,
): Result<RecurringMeal, RecurringError> {
  if (!isIsoDate(place.day)) return err("invalid-day");
  const refs = plan.filter((i) => i.day === place.day && i.slot === place.slot).map((i) => i.ref);
  return createRecurringMeal({ id: input.id, name: input.name, slot: place.slot, weekdays: input.weekdays ?? [weekdayIndex(place.day)], refs });
}

/**
 * The meals of a week template as recurring meals: the entries of one meal that hold the same things on several days become ONE
 * rule that repeats on all those days. `newIds` gives one id per rule made (`recurringIdsNeeded`).
 */
function signature(refs: readonly PlanRef[]): string {
  return JSON.stringify(refs);
}

function groupsOf(template: WeekTemplate): readonly { readonly slot: string; readonly weekdays: readonly number[]; readonly refs: readonly PlanRef[] }[] {
  // One meal on one day: its entries in order.
  const meals = new Map<string, { slot: string; offset: number; refs: PlanRef[] }>();
  for (const entry of template.entries) {
    const key = `${entry.offset}|${entry.slot}`;
    const meal = meals.get(key) ?? { slot: entry.slot, offset: entry.offset, refs: [] };
    meal.refs.push(entry.ref);
    meals.set(key, meal);
  }
  const groups = new Map<string, { slot: string; weekdays: number[]; refs: readonly PlanRef[] }>();
  for (const meal of meals.values()) {
    const key = `${meal.slot}|${signature(meal.refs)}`;
    const group = groups.get(key) ?? { slot: meal.slot, weekdays: [], refs: meal.refs };
    group.weekdays.push(meal.offset);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => Math.min(...a.weekdays) - Math.min(...b.weekdays) || a.slot.localeCompare(b.slot));
}

export const recurringIdsNeeded = (template: WeekTemplate): number => groupsOf(template).length;

export function recurringFromTemplate(template: WeekTemplate, newIds: readonly string[]): Result<readonly RecurringMeal[], RecurringError> {
  const groups = groupsOf(template);
  if (newIds.length < groups.length) return err("missing-ids");
  const made: RecurringMeal[] = [];
  for (const [index, group] of groups.entries()) {
    const id = newIds[index];
    if (id === undefined) return err("missing-ids");
    const rule = createRecurringMeal({ id, name: `${template.name} · ${group.slot}`.slice(0, MAX_RECURRING_NAME), slot: group.slot, weekdays: group.weekdays, refs: group.refs });
    if (!rule.ok) return rule;
    made.push(rule.value);
  }
  return ok(made);
}

/** A meal to propose on one day: the rule it comes from and the day it is for. Nothing is written until the person confirms. */
export type RecurringProposal = Readonly<{ rule: RecurringMeal; day: IsoDate }>;

/**
 * What the recurring meals propose for `day`: the rules that repeat on its weekday, that are not paused, whose meal is still
 * EMPTY in the plan (a meal that already has anything is never touched) and that were not skipped for this day. Days before
 * `today` get no proposal (the past is not planned). Order: by meal slot as it appears in the plan, then by name.
 */
export function proposeRecurring(
  rules: readonly RecurringMeal[],
  plan: readonly PlanItem[],
  day: IsoDate,
  today: IsoDate,
): readonly RecurringProposal[] {
  if (!isIsoDate(day) || !isIsoDate(today) || day < today) return [];
  const weekday = weekdayIndex(day);
  const taken = new Set(plan.filter((i) => i.day === day).map((i) => i.slot));
  const seen = new Set<string>();
  const proposals: RecurringProposal[] = [];
  const ordered = [...rules].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  for (const rule of ordered) {
    if (rule.paused || !rule.weekdays.includes(weekday) || rule.skipped.includes(day)) continue;
    // Two rules for the same empty meal would fill it twice: the first by name is proposed, the other waits (it is not lost).
    if (taken.has(rule.slot) || seen.has(rule.slot)) continue;
    seen.add(rule.slot);
    proposals.push(Object.freeze({ rule, day }));
  }
  return proposals;
}

/** The plan items a confirmed proposal adds: one per thing in the rule, unlocked, with the ids the caller provides. */
export function itemsFromProposal(proposal: RecurringProposal, newIds: readonly string[]): Result<readonly PlanItem[], RecurringError> {
  if (newIds.length < proposal.rule.refs.length) return err("missing-ids");
  const items: PlanItem[] = [];
  for (const [index, ref] of proposal.rule.refs.entries()) {
    const id = newIds[index];
    if (id === undefined) return err("missing-ids");
    const item = createPlanItem({ id, day: proposal.day, slot: proposal.rule.slot, ref });
    if (!item.ok) return item;
    items.push(item.value);
  }
  return ok(items);
}

/** «Not this time»: the rule will not propose `day` again. */
export function skipDay(rule: RecurringMeal, day: IsoDate, today: IsoDate): Result<RecurringMeal, RecurringError> {
  if (!isIsoDate(day) || !isIsoDate(today)) return err("invalid-skip");
  return createRecurringMeal({ ...rule, skipped: pruneSkips([...rule.skipped, day], today) });
}

/** The skipped days that can still matter: today and later, and the last two weeks (so a short look back still agrees). */
export function pruneSkips(skipped: readonly IsoDate[], today: IsoDate): readonly IsoDate[] {
  const cut = (d: IsoDate): boolean => daysBetween(d, today) <= SKIP_KEEP_DAYS;
  return skipped.filter(cut);
}
