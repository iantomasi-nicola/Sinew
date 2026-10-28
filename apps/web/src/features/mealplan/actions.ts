import { checkRecord, mealLogToData, planItemToData, putRecord, removeRecord, type DataContext, type StoredRecord } from "@sinew/data";
import { createMealLogEntry, err, ok, type MealLogEntry, type PlanItem, type Result } from "@sinew/domain";
import type { Changes } from "./mealplan";
import { TARGETS_COLLECTION, TARGETS_ID, targetsToData, type NutrientTargets } from "./targets";

/*
  Everything the Meal Plan screen WRITES. The plan is edited as a list of items in memory (so it can be undone), and what is
  stored is only the difference: new or changed items are written, removed ones become tombstones (other devices must learn of
  them), all in ONE atomic write, so a half-moved day never exists.
*/

export async function commit(ctx: DataContext, changes: Changes): Promise<Result<true, string>> {
  const records: StoredRecord[] = [];
  for (const item of changes.put) {
    const checked = checkRecord(ctx, { collection: "plan_items", id: item.id, data: planItemToData(item), hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`plan_items/${item.id}: ${checked.error}`);
    records.push(checked.value);
  }
  for (const id of changes.remove) {
    const current = await ctx.store.get({ collection: "plan_items", id });
    if (current === undefined || current.deleted) continue;
    records.push({ collection: "plan_items", id, data: null, hlc: ctx.clock.tick(), deleted: true });
  }
  if (records.length === 0) return ok(true);
  const outcomes = await ctx.store.write(records);
  // «stale» means a newer version of the same record is already here (another device acted at the same moment).
  return outcomes.every((o) => o === "written") ? ok(true) : err("stale");
}

/** «Eaten» is a fact, not a plan: it is a meal log entry that points at the plan item, with the same food and quantity. */
export async function markEaten(ctx: DataContext, item: PlanItem): Promise<Result<MealLogEntry, string>> {
  const entry = createMealLogEntry({ id: ctx.newId(), day: item.day, slot: item.slot, ref: item.ref, plannedItemId: item.id });
  if (!entry.ok) return err(entry.error);
  const written = await putRecord(ctx, { collection: "meal_log", id: entry.value.id }, mealLogToData(entry.value));
  if (written.ok) return ok(entry.value);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** Takes back «eaten»: the entries that point at the item are deleted (tombstones). Putting them back is `markEaten` again. */
export async function unmarkEaten(ctx: DataContext, entries: readonly MealLogEntry[]): Promise<Result<true, string>> {
  for (const entry of entries) {
    const removed = await removeRecord(ctx, { collection: "meal_log", id: entry.id });
    if (!removed.ok && removed.error.code !== "not-found") return err(removed.error.code);
  }
  return ok(true);
}

export async function saveTargets(ctx: DataContext, targets: NutrientTargets): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: TARGETS_COLLECTION, id: TARGETS_ID }, targetsToData(targets));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

