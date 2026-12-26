import { checkRecord, ensureSchemas, type DataContext, type StoredRecord } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";

/*
  Writes the difference of an undo step (what `stepHistory` produces) for any list of items kept as one record each: new or changed
  items are written, removed ones become tombstones (other devices must learn of them), all in ONE atomic write, so a half-moved day or
  week never exists. Written once for the meal plan and the training plan.
*/

export interface ChangeWrite<T extends { readonly id: string }> {
  /** The collection the items live in. */
  readonly collection: string;
  /** The stored shape of an item. */
  readonly toData: (item: T) => unknown;
}

export interface ItemChanges<T> {
  /** Items to write: new or changed. */
  readonly put: readonly T[];
  /** Ids to delete. */
  readonly remove: readonly string[];
}

export async function commitChanges<T extends { readonly id: string }>(ctx: DataContext, write: ChangeWrite<T>, changes: ItemChanges<T>): Promise<Result<true, string>> {
  await ensureSchemas(ctx);
  const records: StoredRecord[] = [];
  for (const item of changes.put) {
    const checked = checkRecord(ctx, { collection: write.collection, id: item.id, data: write.toData(item), hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`${write.collection}/${item.id}: ${checked.error}`);
    records.push(checked.value);
  }
  for (const id of changes.remove) {
    const current = await ctx.store.get({ collection: write.collection, id });
    if (current === undefined || current.deleted) continue;
    records.push({ collection: write.collection, id, data: null, hlc: ctx.clock.tick(), deleted: true });
  }
  if (records.length === 0) return ok(true);
  const outcomes = await ctx.store.write(records);
  // «stale» means a newer version of the same record is already here (another device acted at the same moment).
  return outcomes.every((o) => o === "written") ? ok(true) : err("stale");
}
