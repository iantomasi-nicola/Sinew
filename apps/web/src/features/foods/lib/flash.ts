import { commitRecords, putRecord, removeRecord, type Json, type RecordKey } from "@sinew/data";
import { isIsoDate } from "@sinew/domain";
import { z } from "zod";
import type { AppRuntime } from "../../../data/types";

/*
  What the next screen should tell the person: «saved», or «deleted, undo». It travels in the navigation state of the
  route, so it survives a reload of that one history entry and never becomes a global. The state is read through a
  schema like any other input.
*/

const RestoreSchema = z.object({ collection: z.enum(["foods", "recipes", "food_prices"]), id: z.string(), data: z.json() });
export type Restore = z.infer<typeof RestoreSchema>;

/** What is needed to give one food back the carbohydrates it had: `after` says whether the food still holds what was written. */
export const CarbUndoSchema = z.object({ id: z.string(), before: z.number(), after: z.number(), accessedAt: z.string().refine(isIsoDate).nullable() });
export type CarbUndo = z.infer<typeof CarbUndoSchema>;

/** One record the merge of two foods changed: what it was (`data`), or `null` when the merge created it. */
const MergeUndoSchema = z.object({ collection: z.string(), id: z.string(), data: z.json().nullable() });

export const FlashSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("merged"), name: z.string(), undo: z.array(MergeUndoSchema) }),
  z.object({ kind: z.literal("saved"), name: z.string() }),
  z.object({ kind: z.literal("deleted"), name: z.string(), restore: z.array(RestoreSchema) }),
  z.object({ kind: z.literal("reread"), changed: z.number().int().nonnegative(), undo: z.array(CarbUndoSchema) }),
]);
export type Flash = z.infer<typeof FlashSchema>;

export function readFlash(state: unknown): Flash | null {
  const parsed = FlashSchema.safeParse(state);
  return parsed.success ? parsed.data : null;
}

/** Deletes by tombstone and returns what is needed to bring the records back. Records that are already gone are skipped. */
export async function deleteRecords(runtime: AppRuntime, keys: readonly RecordKey[]): Promise<readonly Restore[] | "failed"> {
  const restore: Restore[] = [];
  for (const key of keys) {
    const current = await runtime.data.store.get(key);
    if (current === undefined || current.deleted) continue;
    const removed = await removeRecord(runtime.data.ctx, key);
    if (!removed.ok) return "failed";
    const parsed = RestoreSchema.safeParse({ collection: key.collection, id: key.id, data: current.data });
    if (parsed.success) restore.push(parsed.data);
  }
  return restore;
}

/** Writes the deleted records again (a newer version than the tombstone, so every device sees them return). */
export async function restoreRecords(runtime: AppRuntime, restore: readonly Restore[]): Promise<boolean> {
  for (const entry of restore) {
    const written = await putRecord(runtime.data.ctx, { collection: entry.collection, id: entry.id }, entry.data as Json);
    if (!written.ok) return false;
  }
  return true;
}

/** Gives back what a merge of two foods changed, in one write: the duplicate returns and what pointed at it points at it again. */
export async function undoMerge(runtime: AppRuntime, undo: readonly z.infer<typeof MergeUndoSchema>[]): Promise<boolean> {
  const puts = undo.filter((u) => u.data !== null).map((u) => ({ key: { collection: u.collection, id: u.id }, data: u.data as Json }));
  const removes = undo.filter((u) => u.data === null).map((u) => ({ collection: u.collection, id: u.id }));
  return (await commitRecords(runtime.data.ctx, { puts, removes })).ok;
}
