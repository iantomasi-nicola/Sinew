import {
  foodFromData,
  foodPriceFromData,
  hlcWall,
  recipeFromData,
  type FoodPrice,
  type StoredRecord,
} from "@sinew/data";
import type { Food, Recipe, Result } from "@sinew/domain";
import type { CollectionState } from "../../../data/useCollection";

/** A stored row that the domain refused to read: set aside with its one-line reason, never shown as a value and never a blank page. */
export interface Unreadable {
  readonly id: string;
  readonly reason: string;
}

export interface Loaded<T> {
  readonly items: readonly T[];
  readonly unreadable: readonly Unreadable[];
  /** Wall clock (epoch ms) of the last write of each item, to order by recency. */
  readonly touched: ReadonlyMap<string, number>;
}

/** Turns the live records of a collection into domain values through their bridge; what cannot be read is listed apart. */
export function readAll<T extends { readonly id: string }>(records: readonly StoredRecord[], read: (data: unknown) => Result<T, string>): Loaded<T> {
  const items: T[] = [];
  const unreadable: Unreadable[] = [];
  const touched = new Map<string, number>();
  for (const record of records) {
    const made = read(record.data);
    if (made.ok) {
      items.push(made.value);
      touched.set(made.value.id, hlcWall(record.hlc));
    } else {
      unreadable.push({ id: record.id, reason: made.error });
    }
  }
  return { items, unreadable, touched };
}

export const readFoods = (records: readonly StoredRecord[]): Loaded<Food> => readAll(records, foodFromData);
export const readRecipes = (records: readonly StoredRecord[]): Loaded<Recipe> => readAll(records, recipeFromData);

/** Prices are keyed by food: one current price per food. */
export function readPrices(state: CollectionState): ReadonlyMap<string, FoodPrice> {
  const map = new Map<string, FoodPrice>();
  if (state.status !== "ready") return map;
  for (const record of state.records) {
    const made = foodPriceFromData(record.data);
    if (made.ok) map.set(made.value.foodId, made.value);
  }
  return map;
}

/** Several collections read together: failed if any failed, loading while any loads, otherwise the first one (the others are ready too). */
export function together(first: CollectionState, ...others: readonly CollectionState[]): CollectionState {
  const all = [first, ...others];
  return all.find((s) => s.status === "failed") ?? all.find((s) => s.status === "loading") ?? first;
}
