import { createFreeIntake, FREE_KCAL_MAX, FREE_MACRO_MAX, type FreeIntakeInput } from "./freeintake";
import { err, ok, type Result } from "./result";

/**
 * A dish estimated from a PHOTO: a few items with grams and energy that the model guessed. Nothing in it was read or measured, so
 * it can only ever become an ESTIMATED free-energy entry (`dishFreeIntake`), never a food of the library and never a number
 * that looks measured. The person corrects the grams and removes items before anything is saved. Pure: no network, no clock.
 */
export type DishConfidence = "low" | "medium" | "high";

export type DishItem = Readonly<{
  name: string;
  /** Estimated weight of the item on the plate, in grams. */
  grams: number;
  kcal: number;
  /** A macro the model did not give is `null`, never 0. */
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}>;

export type DishEstimate = Readonly<{
  /** What the dish is, in one phrase («Pasta al pomodoro»). */
  name: string;
  items: readonly DishItem[];
  confidence: DishConfidence;
  /** The model's one line about what it saw and how sure it is. */
  reason: string;
}>;

export type DishError = "invalid-name" | "invalid-items" | "invalid-grams" | "invalid-energy" | "invalid-macro" | "too-many-items" | "too-large" | "unknown-item";

export const DISH_MAX_ITEMS = 12;
export const DISH_MAX_NAME = 120;
/** A plate has no more than this: a bound that stops a runaway estimate from becoming a day. */
export const DISH_MAX_GRAMS = 3_000;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function itemOf(item: DishItem): Result<DishItem, DishError> {
  const name = item.name.trim();
  if (name === "" || name.length > DISH_MAX_NAME) return err("invalid-name");
  if (!finite(item.grams) || !(item.grams > 0) || item.grams > DISH_MAX_GRAMS) return err("invalid-grams");
  if (!finite(item.kcal) || item.kcal < 0 || item.kcal > FREE_KCAL_MAX) return err("invalid-energy");
  for (const m of [item.protein, item.carbs, item.fat]) {
    if (m !== null && (!finite(m) || m < 0 || m > FREE_MACRO_MAX)) return err("invalid-macro");
  }
  return ok(Object.freeze({ name, grams: item.grams, kcal: item.kcal, protein: item.protein, carbs: item.carbs, fat: item.fat }));
}

export function createDishEstimate(input: DishEstimate): Result<DishEstimate, DishError> {
  const name = input.name.trim();
  if (name === "" || name.length > DISH_MAX_NAME) return err("invalid-name");
  if (input.items.length === 0) return err("invalid-items");
  if (input.items.length > DISH_MAX_ITEMS) return err("too-many-items");
  const items: DishItem[] = [];
  for (const item of input.items) {
    const made = itemOf(item);
    if (!made.ok) return made;
    items.push(made.value);
  }
  const estimate = Object.freeze({ name, items: Object.freeze(items), confidence: input.confidence, reason: input.reason.trim() });
  return dishTotals(estimate.items).kcal > FREE_KCAL_MAX ? err("too-large") : ok(estimate);
}

export type DishTotals = Readonly<{ grams: number; kcal: number; protein: number | null; carbs: number | null; fat: number | null }>;

/** A macro is known only if EVERY item gave it: a partial sum is never passed off as the total (unknown is not zero). */
export function dishTotals(items: readonly DishItem[]): DishTotals {
  const sum = (pick: (i: DishItem) => number | null): number | null => {
    let total = 0;
    for (const item of items) {
      const v = pick(item);
      if (v === null) return null;
      total += v;
    }
    return items.length === 0 ? null : total;
  };
  return Object.freeze({ grams: items.reduce((a, i) => a + i.grams, 0), kcal: items.reduce((a, i) => a + i.kcal, 0), protein: sum((i) => i.protein), carbs: sum((i) => i.carbs), fat: sum((i) => i.fat) });
}

/** The person says an item weighs `grams`: its energy and macros scale in proportion (the model's per-gram estimate is kept). */
export function dishWithGrams(estimate: DishEstimate, index: number, grams: number): Result<DishEstimate, DishError> {
  const item = estimate.items[index];
  if (item === undefined) return err("unknown-item");
  if (!finite(grams) || !(grams > 0) || grams > DISH_MAX_GRAMS) return err("invalid-grams");
  const k = grams / item.grams;
  const scale = (v: number | null): number | null => (v === null ? null : v * k);
  const next: DishItem = { name: item.name, grams, kcal: item.kcal * k, protein: scale(item.protein), carbs: scale(item.carbs), fat: scale(item.fat) };
  return createDishEstimate({ ...estimate, items: estimate.items.map((i, n) => (n === index ? next : i)) });
}

/** The person says an item is not on the plate (or not eaten): it leaves the estimate. The last item cannot be removed (nothing would be left to save). */
export function dishWithout(estimate: DishEstimate, index: number): Result<DishEstimate, DishError> {
  if (estimate.items[index] === undefined) return err("unknown-item");
  return createDishEstimate({ ...estimate, items: estimate.items.filter((_, n) => n !== index) });
}

/** What is saved when the person confirms: free energy, ALWAYS `estimated`, with the dish's name. Energy and macros are rounded to whole units. */
export function dishFreeIntake(estimate: DishEstimate, name: string = estimate.name): Result<FreeIntakeInput, DishError> {
  const totals = dishTotals(estimate.items);
  // Half up, without Math (the domain has none): the values are never negative.
  const half = (v: number): number => v + 0.5 - ((v + 0.5) % 1);
  const round = (v: number | null): number | null => (v === null ? null : half(v));
  const input: FreeIntakeInput = { kcal: half(totals.kcal), protein: round(totals.protein), carbs: round(totals.carbs), fat: round(totals.fat), source: "estimated", label: name.trim() === "" ? estimate.name : name };
  const checked = createFreeIntake(input);
  return checked.ok ? ok(input) : err("invalid-energy");
}
