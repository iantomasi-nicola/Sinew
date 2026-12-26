import { z } from "zod";
import { err, ok, type Result } from "@sinew/domain";
import { parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridge for the foods and recipes the person marked (`food_marks`, SNW-3101, SNW-1011): ONE record per food or recipe, under the
 * id of the food or recipe itself (a UUID is never both), so two devices marking different foods never overwrite each other. A mark is
 * a favourite (the filling prefers it) or an exclusion (the filling never plans it); one thing cannot be both. Removing the mark is
 * deleting the record.
 */
export const FOOD_MARKS_COLLECTION = "food_marks";
export const FOOD_MARK_KINDS = ["food", "recipe"] as const;
export const FOOD_MARK_VALUES = ["favourite", "excluded"] as const;

export type FoodMark = Readonly<{ kind: (typeof FOOD_MARK_KINDS)[number]; mark: (typeof FOOD_MARK_VALUES)[number] }>;

export const FoodMarkDataSchema = z.object({ kind: z.enum(FOOD_MARK_KINDS), mark: z.enum(FOOD_MARK_VALUES) });

export function foodMarkFromData(data: unknown): Result<FoodMark, string> {
  const parsed = parseWith(FoodMarkDataSchema, data);
  return parsed.ok ? ok({ kind: parsed.value.kind, mark: parsed.value.mark }) : err(parsed.error);
}

export function foodMarkToData(mark: FoodMark): Json {
  return { kind: mark.kind, mark: mark.mark };
}

/** The four sets of ids the filling and the pickers read. */
export type FoodMarkSets = Readonly<{
  favouriteFoods: ReadonlySet<string>;
  favouriteRecipes: ReadonlySet<string>;
  excludedFoods: ReadonlySet<string>;
  excludedRecipes: ReadonlySet<string>;
}>;

/** The live records that read as a mark, split into the four sets; deleted and invalid ones are left out (they stay in the store). */
export function marksFromRecords(records: readonly StoredRecord[]): FoodMarkSets {
  const sets = { favouriteFoods: new Set<string>(), favouriteRecipes: new Set<string>(), excludedFoods: new Set<string>(), excludedRecipes: new Set<string>() };
  for (const record of records) {
    if (record.collection !== FOOD_MARKS_COLLECTION || record.deleted) continue;
    const read = foodMarkFromData(record.data);
    if (!read.ok) continue;
    const { kind, mark } = read.value;
    if (mark === "favourite") (kind === "food" ? sets.favouriteFoods : sets.favouriteRecipes).add(record.id);
    else (kind === "food" ? sets.excludedFoods : sets.excludedRecipes).add(record.id);
  }
  return sets;
}

export const FOOD_MARKS_COLLECTION_SCHEMAS: CollectionSchemas = {
  [FOOD_MARKS_COLLECTION]: viaFactory(foodMarkFromData),
};
