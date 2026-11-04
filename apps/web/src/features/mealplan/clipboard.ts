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
