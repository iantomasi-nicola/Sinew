import { checkRecord, mealLogToData, movementToData, planItemToData, putRecord, type DataContext, type StoredRecord } from "@sinew/data";
import { consumptionFromLog, createMealLogEntry, err, ok, reversalMovement, type MealLogEntry, type PlanItem, type IsoDate, type Recipe, type Result, type StockMovement } from "@sinew/domain";
import { consumptionIdFor, reversalIdFor } from "../pantry/actions";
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

/** What eating an entry takes out of the pantry: one consumption per ingredient, each with an id derived from the entry and the food. */
function consumptionsOf(entry: MealLogEntry, recipes: ReadonlyMap<string, Recipe>): Result<readonly StockMovement[], string> {
  const movements = consumptionFromLog(entry, recipes, (foodId) => consumptionIdFor(entry.id, foodId));
  return movements.ok ? ok(movements.value) : err(String(movements.error));
}

async function writeAll(ctx: DataContext, records: readonly StoredRecord[]): Promise<Result<true, string>> {
  const outcomes = await ctx.store.write(records);
  // «stale» means a newer version of the same record is already here: for ids derived from the action that is the same fact.
  return outcomes.length === records.length ? ok(true) : err("stale");
}

/**
 * «Eaten» is a fact, not a plan: a meal log entry that points at the plan item, with the same food and quantity, AND the
 * consumption it takes out of the pantry, written together in one atomic write (a meal that is eaten but still in the stock,
 * or the other way round, never exists). The stock itself is never touched: only movements are added.
 */
export async function markEaten(ctx: DataContext, item: PlanItem, recipes: ReadonlyMap<string, Recipe>): Promise<Result<MealLogEntry, string>> {
  const entry = createMealLogEntry({ id: ctx.newId(), day: item.day, slot: item.slot, ref: item.ref, plannedItemId: item.id });
  if (!entry.ok) return err(entry.error);
  const consumptions = consumptionsOf(entry.value, recipes);
  if (!consumptions.ok) return err(consumptions.error);
  const records: StoredRecord[] = [];
  const log = checkRecord(ctx, { collection: "meal_log", id: entry.value.id, data: mealLogToData(entry.value), hlc: ctx.clock.tick(), deleted: false });
  if (!log.ok) return err(`meal_log/${entry.value.id}: ${log.error}`);
  records.push(log.value);
  for (const movement of consumptions.value) {
    const checked = checkRecord(ctx, { collection: "stock_movements", id: movement.id, data: movementToData({ ...movement, recordedAt: movement.recordedAt ?? ctx.now() }), hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`stock_movements/${movement.id}: ${checked.error}`);
    records.push(checked.value);
  }
  const written = await writeAll(ctx, records);
  return written.ok ? ok(entry.value) : written;
}

/**
 * Takes back «eaten»: the entries that point at the item are deleted (tombstones) and each consumption they wrote is undone by
 * a movement that points at it (the ledger is never edited). Putting them back is `markEaten` again, which is a new entry.
 */
export async function unmarkEaten(ctx: DataContext, entries: readonly MealLogEntry[], recipes: ReadonlyMap<string, Recipe>, today: IsoDate): Promise<Result<true, string>> {
  const records: StoredRecord[] = [];
  for (const entry of entries) {
    const current = await ctx.store.get({ collection: "meal_log", id: entry.id });
    if (current === undefined || current.deleted) continue;
    records.push({ collection: "meal_log", id: entry.id, data: null, hlc: ctx.clock.tick(), deleted: true });
    const consumptions = consumptionsOf(entry, recipes);
    // An entry whose recipe or food is gone has nothing to give back: the log entry is still taken back.
    if (!consumptions.ok) continue;
    for (const movement of consumptions.value) {
      const undo = reversalMovement(reversalIdFor(movement.id), movement.foodId, today, movement.id);
      const checked = checkRecord(ctx, { collection: "stock_movements", id: undo.id, data: movementToData({ ...undo, recordedAt: ctx.now() }), hlc: ctx.clock.tick(), deleted: false });
      if (!checked.ok) return err(`stock_movements/${undo.id}: ${checked.error}`);
      records.push(checked.value);
    }
  }
  if (records.length === 0) return ok(true);
  return writeAll(ctx, records);
}

export async function saveTargets(ctx: DataContext, targets: NutrientTargets): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: TARGETS_COLLECTION, id: TARGETS_ID }, targetsToData(targets));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

