import { foodFromData, foodToData, putRecords, type Json, type RecordKey } from "@sinew/data";
import { createFood, isIsoDate, rereadCarbs, type CarbReread, type CarbsOfRecord, type Food, type IsoDate } from "@sinew/domain";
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

/** A food as stored now, or `null` when it is gone, unreadable or no longer from a reference record. */
async function stored(runtime: AppRuntime, id: string): Promise<Food | null> {
  const record = await runtime.data.store.get({ collection: "foods", id });
  if (record === undefined || record.deleted) return null;
  const made = foodFromData(record.data);
  return made.ok && made.value.reference !== null ? made.value : null;
}

/** The record of a food with other carbohydrates and another day of reading; everything else as it is. `null` if the domain refuses it. */
function withCarbs(food: Food, carbs: number, accessedAt: IsoDate): { readonly key: RecordKey; readonly data: Json } | null {
  if (food.reference === null) return null;
  const made = createFood({ ...food, per100: { ...food.per100, carbs }, reference: { ...food.reference, accessedAt } });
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
    if (now === null || now.reference === null || before === null || before === undefined || before !== food.per100.carbs) continue;
    const after = outcome.kind === "change" ? outcome.after : before;
    const write = withCarbs(now, after, today);
    if (write === null) continue;
    writes.push(write);
    undo.push({ id: food.id, before, after, accessedAt: now.reference.accessedAt });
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
    const write = withCarbs(now, before, accessedAt);
    if (write === null) return false;
    writes.push(write);
  }
  return (await putRecords(runtime.data.ctx, writes)).ok;
}
