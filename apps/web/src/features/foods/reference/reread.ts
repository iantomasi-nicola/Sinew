import { foodFromData, foodToData, putRecords, type Json, type RecordKey } from "@sinew/data";
import { createFood, isIsoDate, rereadCarbs, rereadOffCarbs, type CarbReread, type CarbsOfRecord, type Food, type IsoDate, type OffProduct } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import type { CarbUndo } from "../lib/flash";

/*
  Reading again the USDA records of foods saved when the fibre was still counted in the carbohydrates (SNW-2904). Nothing here runs on its own:
  the page shows what would change, and only the person's confirmation reaches `applyReread`.
*/

/** One food and what its record says today. `gone`: the database no longer has the record. */
export interface Reread {
  readonly food: Food;
  readonly outcome: CarbReread | { readonly kind: "gone" };
}

export function compareWithRecords(foods: readonly Food[], records: ReadonlyMap<string, CarbsOfRecord>): readonly Reread[] {
  return foods.map((food) => {
    const record = food.reference === null ? undefined : records.get(food.reference.id);
    return { food, outcome: record === undefined ? { kind: "gone" } : rereadCarbs(food.per100.carbs ?? 0, record) };
  });
}

/** Foods saved from Open Food Facts against the product as the service gives it today, by barcode; a product it does not have is `gone`. */
export function compareWithOff(foods: readonly Food[], products: ReadonlyMap<string, OffProduct>): readonly Reread[] {
  return foods.map((food) => {
    const product = food.barcode === null ? undefined : products.get(food.barcode);
    return { food, outcome: product === undefined ? { kind: "gone" } : rereadOffCarbs(food.per100.carbs ?? 0, product) };
  });
}

/** A food as stored now, or `null` when it is gone, unreadable or from neither a reference record nor Open Food Facts. */
async function stored(runtime: AppRuntime, id: string): Promise<Food | null> {
  const record = await runtime.data.store.get({ collection: "foods", id });
  if (record === undefined || record.deleted) return null;
  const made = foodFromData(record.data);
  return made.ok && (made.value.reference !== null || made.value.source === "open-food-facts") ? made.value : null;
}

/**
 * The record of a food with other carbohydrates and, for a USDA food, another day of reading; everything else as it is. `null` if the domain refuses it.
 * A food from Open Food Facts keeps no day: writing it is what stops it being proposed again (its last write is the date).
 */
function withCarbs(food: Food, carbs: number, accessedAt: IsoDate | null): { readonly key: RecordKey; readonly data: Json } | null {
  const reference = food.reference === null || accessedAt === null ? food.reference : { ...food.reference, accessedAt };
  const made = createFood({ ...food, per100: { ...food.per100, carbs }, reference });
  return made.ok ? { key: { collection: "foods", id: food.id }, data: foodToData(made.value) } : null;
}

/**
 * Writes in one operation the carbohydrates of the chosen foods and, for the foods that need no change, only the day of the new reading (so they are not proposed
 * again). A food edited in the meantime is left alone. Returns what undoes it, or `null` when nothing was written.
 */
export async function applyReread(runtime: AppRuntime, rereads: readonly Reread[], today: string): Promise<{ readonly changed: number; readonly undo: readonly CarbUndo[] } | null> {
  if (!isIsoDate(today)) return null;
  const writes: { readonly key: RecordKey; readonly data: Json }[] = [];
  const undo: CarbUndo[] = [];
  let changed = 0;
  for (const { food, outcome } of rereads) {
    if (outcome.kind === "gone") continue;
    const now = await stored(runtime, food.id);
    const before = now?.per100.carbs;
    if (now === null || before === null || before === undefined || before !== food.per100.carbs) continue;
    const after = outcome.kind === "change" ? outcome.after : before;
    const write = withCarbs(now, after, now.reference === null ? null : today);
    if (write === null) continue;
    writes.push(write);
    undo.push({ id: food.id, before, after, accessedAt: now.reference?.accessedAt ?? null });
    if (outcome.kind === "change") changed += 1;
  }
  if (writes.length === 0) return null;
  const written = await putRecords(runtime.data.ctx, writes);
  return written.ok ? { changed, undo } : null;
}

/** Gives back the carbohydrates and the day of reading. A food whose carbohydrates are no longer the ones written keeps what it has; other edits are kept in any case. */
export async function undoReread(runtime: AppRuntime, undo: readonly CarbUndo[]): Promise<boolean> {
  const writes: { readonly key: RecordKey; readonly data: Json }[] = [];
  for (const { id, before, after, accessedAt } of undo) {
    const now = await stored(runtime, id);
    if (now === null || now.per100.carbs !== after) continue;
    const write = withCarbs(now, before, accessedAt === null || !isIsoDate(accessedAt) ? null : accessedAt);
    if (write === null) return false;
    writes.push(write);
  }
  return (await putRecords(runtime.data.ctx, writes)).ok;
}
