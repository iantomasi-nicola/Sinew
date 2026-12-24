import { err, ok, type IsoDate, type PlanError, type PlanItem, type PlanRef, type Result } from "@sinew/domain";
import { addItem } from "./mealplan";

/*
  The clipboard of the Meal Plan: ONE meal copied, ready to be pasted into any other meal. It holds the references (what and how much),
  not the items, so the source can change or disappear afterwards and the paste is still what was copied. Pure: no store, no screen.
*/

export interface MealPlace {
  readonly day: IsoDate;
  readonly slot: string;
}

export interface Clip {
  readonly from: MealPlace;
  readonly refs: readonly PlanRef[];
}

/** The entries of one meal as a clip; `null` when the meal is empty (nothing to copy is not an empty clip). */
export function clipOf(items: readonly PlanItem[], from: MealPlace): Clip | null {
  const refs = items.filter((i) => i.day === from.day && i.slot === from.slot).map((i) => i.ref);
  return refs.length === 0 ? null : { from, refs };
}

/** Adds one new entry per reference to the meal `to`, with the ids given. Entries are new and never locked. Shared by paste and by the library. */
export function addRefs(items: readonly PlanItem[], refs: readonly PlanRef[], to: MealPlace, ids: readonly string[]): Result<readonly PlanItem[], PlanError> {
  if (ids.length < refs.length) return err("missing-ids");
  let next = items;
  for (let i = 0; i < refs.length; i += 1) {
    const ref = refs[i];
    const id = ids[i];
    if (ref === undefined || id === undefined) return err("missing-ids");
    const added = addItem(next, { id, day: to.day, slot: to.slot, ref });
    if (!added.ok) return added;
    next = added.value;
  }
  return ok(next);
}

/** Pastes the clip's entries into the meal `to`. */
export const pasteClip = (items: readonly PlanItem[], clip: Clip, to: MealPlace, ids: readonly string[]): Result<readonly PlanItem[], PlanError> => addRefs(items, clip.refs, to, ids);

/** A whole day on the clipboard: the references of each of its meals, so the source can change afterwards and the paste is still what was copied. */
export interface DayClip {
  readonly from: IsoDate;
  readonly meals: readonly { readonly slot: string; readonly refs: readonly PlanRef[] }[];
}

/** The entries of one day as a clip, meal by meal in the order they were planned; `null` when the day is empty. */
export function dayClipOf(items: readonly PlanItem[], from: IsoDate): DayClip | null {
  const meals: { slot: string; refs: PlanRef[] }[] = [];
  for (const item of items) {
    if (item.day !== from) continue;
    const meal = meals.find((m) => m.slot === item.slot);
    if (meal === undefined) meals.push({ slot: item.slot, refs: [item.ref] });
    else meal.refs.push(item.ref);
  }
  return meals.length === 0 ? null : { from, meals };
}

/** How many entries a day clip holds: the number of ids a paste needs. */
export const dayClipSize = (clip: DayClip): number => clip.meals.reduce((sum, m) => sum + m.refs.length, 0);

/** Adds every entry of the day clip to `to`, each in its own meal, with the ids given (consumed in order). Like a meal paste it adds and never replaces. */
export function pasteDayClip(items: readonly PlanItem[], clip: DayClip, to: IsoDate, ids: readonly string[]): Result<readonly PlanItem[], PlanError> {
  let next = items;
  let used = 0;
  for (const meal of clip.meals) {
    const added = addRefs(next, meal.refs, { day: to, slot: meal.slot }, ids.slice(used, used + meal.refs.length));
    if (!added.ok) return added;
    next = added.value;
    used += meal.refs.length;
  }
  return ok(next);
}
