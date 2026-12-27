import type { AppRuntime } from "../../../data/types";
import type { FoodForm } from "../lib/food-form";
import { sameForm } from "../lib/food-form";

/*
  The answer of «Fill in with AI» kept in memory for a few minutes after the sheet is closed with Discard (SNW-571), so the proposals
  can be looked at again without asking (and paying) twice. Memory only, one per runtime and food, never written anywhere; the answer is
  offered again only if the form is exactly as it was when it was asked, and it is dropped when the proposals are applied.
*/

export const KEPT_MS = 10 * 60 * 1000;

interface Kept<T> {
  readonly answered: T;
  readonly form: FoodForm;
  readonly at: number;
}

const store = new WeakMap<AppRuntime, Map<string, Kept<unknown>>>();
const keyOf = (id: string | null): string => id ?? "new";

export function keepAnswer<T>(runtime: AppRuntime, id: string | null, form: FoodForm, answered: T): void {
  const map = store.get(runtime) ?? new Map<string, Kept<unknown>>();
  map.set(keyOf(id), { answered, form, at: runtime.data.ctx.now() });
  store.set(runtime, map);
}

/** The kept answer for this food when it is recent and the form has not changed since; `null` otherwise. */
export function keptAnswer<T>(runtime: AppRuntime, id: string | null, form: FoodForm): T | null {
  const kept = store.get(runtime)?.get(keyOf(id));
  if (kept === undefined || runtime.data.ctx.now() - kept.at > KEPT_MS || !sameForm(kept.form, form)) return null;
  return kept.answered as T;
}

export function dropAnswer(runtime: AppRuntime, id: string | null): void {
  store.get(runtime)?.delete(keyOf(id));
}
