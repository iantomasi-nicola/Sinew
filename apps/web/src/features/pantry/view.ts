import { z } from "zod";
import { endsOn, type FoodState } from "./kitchen";

/*
  How the pantry list is shown: the order and one filter. Pure functions over the states the kitchen computed (nothing is
  stored about the foods), plus the person's own choice, kept on this device only.
*/

export const SORTS = ["az", "za", "quantity", "low"] as const;
export type Sort = (typeof SORTS)[number];

export const FILTERS = ["home", "buy", "reserved"] as const;
export type Filter = (typeof FILTERS)[number];

export const ViewSchema = z.object({
  sort: z.enum(SORTS),
  /** `null` is «all». */
  filter: z.enum(FILTERS).nullable(),
});
export type View = z.infer<typeof ViewSchema>;

export const DEFAULT_VIEW: View = { sort: "az", filter: null };

const KEY = "sinew.pantry.view";

const positive = (q: { readonly amount: number } | null): boolean => q !== null && q.amount > 0;

export function matchesFilter(state: FoodState, filter: Filter | null): boolean {
  switch (filter) {
    case null:
      return true;
    case "home":
      return state.available.amount > 0;
    case "buy":
      return positive(state.toBuy);
    case "reserved":
      return positive(state.reserved);
  }
}

const byName = (a: FoodState, b: FoodState): number => a.food.name.localeCompare(b.food.name) || (a.food.id < b.food.id ? -1 : 1);

/**
 * `low` puts first what the plan cannot cover (most missing first), then what runs out soonest by the plan, then the
 * rest by name. `quantity` is most at home first; amounts are in each food's base unit, so a food counted in g and one
 * counted in ml are compared by number only, and ties fall back to the name.
 */
export function sortStates(states: readonly FoodState[], sort: Sort): FoodState[] {
  const copy = [...states];
  switch (sort) {
    case "az":
      return copy.sort(byName);
    case "za":
      return copy.sort((a, b) => byName(b, a));
    case "quantity":
      return copy.sort((a, b) => b.available.amount - a.available.amount || byName(a, b));
    case "low":
      return copy.sort((a, b) => {
        const missing = (b.toBuy?.amount ?? 0) - (a.toBuy?.amount ?? 0);
        if (missing !== 0) return missing;
        const ends = (endsOn(a) ?? "9999-99-99").localeCompare(endsOn(b) ?? "9999-99-99");
        return ends || byName(a, b);
      });
  }
}

/** The saved choice, or the default. Storage can be blocked or hold something else: the list then just shows its default. */
export function loadView(): View {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return DEFAULT_VIEW;
    const parsed = ViewSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_VIEW;
  } catch {
    return DEFAULT_VIEW;
  }
}

export function saveView(view: View): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(view));
  } catch {
    // Not kept: the list still works, it only starts from the default after a reload.
  }
}
