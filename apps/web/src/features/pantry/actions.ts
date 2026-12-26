import { checkRecord, ensureSchemas, movementToData, nameUuid, putRecord, type DataContext, type Json, type StoredRecord } from "@sinew/data";
import {
  convertQuantity,
  conversionFor,
  createQuantity,
  err,
  ok,
  reversalMovement,
  type Food,
  type IsoDate,
  type Quantity,
  type Result,
  type StockMovement,
  type UseFirst,
} from "@sinew/domain";

/*
  Everything the Pantry and Shopping screens WRITE goes through here, and it is always a movement of the stock ledger
  (or a record next to it): the stock is never a number that gets changed. Ids that stand for «this purchase» or «this undo»
  are derived from what they are about, so two devices doing the same thing write the same record instead of two.
*/

/** Namespace of the ids derived by the shopping flow. Fixed forever: changing it would change every id. */
export const SHOPPING_NAMESPACE = "6f2b8c1e-4a7d-4d39-9b52-1e0a3c7d9f84";

/** The id of the n-th purchase of a food on a day (n counts every purchase of that day, undone ones included, so a new purchase after an undo is a new record). */
export const purchaseIdFor = (foodId: string, day: IsoDate, ordinal: number): string => nameUuid(SHOPPING_NAMESPACE, `purchase:${foodId}:${day}:${String(ordinal)}`);

/** The id of the undo of a movement: undoing twice, on one device or two, is the same record. */
export const reversalIdFor = (targetId: string): string => nameUuid(SHOPPING_NAMESPACE, `reversal:${targetId}`);

/** The id of the consumption that eating a meal log entry takes out of one food's stock: the same entry never writes two. */
export const consumptionIdFor = (entryId: string, foodId: string): string => nameUuid(SHOPPING_NAMESPACE, `consumption:${entryId}:${foodId}`);

/** The id of the single current price record of a food. */
export const priceIdFor = (foodId: string): string => nameUuid(SHOPPING_NAMESPACE, `price:${foodId}`);

/** The id of the purchase record of an extra on a day: ticking it on two devices the same day writes the same record, another day writes another one (the history of what was paid). */
export const extraPurchaseIdFor = (extraId: string, day: string): string => nameUuid(SHOPPING_NAMESPACE, `extra-purchase:${extraId}:${day}`);

export interface Item {
  readonly collection: string;
  readonly id: string;
  readonly data: Json;
}

/** Several records in one atomic write, through the same gate as a single one (schema check, clock stamp). */
export async function putRecords(ctx: DataContext, items: readonly Item[]): Promise<Result<true, string>> {
  await ensureSchemas(ctx);
  const records: StoredRecord[] = [];
  for (const item of items) {
    const checked = checkRecord(ctx, { collection: item.collection, id: item.id, data: item.data, hlc: ctx.clock.tick(), deleted: false });
    if (!checked.ok) return err(`${item.collection}/${item.id}: ${checked.error}`);
    records.push(checked.value);
  }
  // «stale» means a newer version of the same record is already here: for an id derived from the action that is the same fact.
  await ctx.store.write(records);
  return ok(true);
}

export async function recordMovement(ctx: DataContext, movement: StockMovement): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "stock_movements", id: movement.id }, movementToData({ ...movement, recordedAt: movement.recordedAt ?? ctx.now() }));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** Undo a movement with a movement that points at it. Nothing happens if it was already undone. */
export async function undoMovement(ctx: DataContext, movements: readonly StockMovement[], target: Pick<StockMovement, "id" | "foodId">, today: IsoDate): Promise<Result<boolean, string>> {
  if (movements.some((m) => m.kind === "reversal" && m.reverses === target.id)) return ok(false);
  const written = await recordMovement(ctx, reversalMovement(reversalIdFor(target.id), target.foodId, today, target.id));
  return written.ok ? ok(true) : written;
}

/** «It is finished»: counts zero at home, i.e. the correction that takes away exactly what the ledger says is there. Undone like any movement. */
export async function finishStock(ctx: DataContext, food: Food, available: Quantity, day: IsoDate): Promise<Result<StockMovement, string>> {
  const zero = createQuantity(0, food.basis);
  if (!zero.ok) return err(zero.error);
  const movement = movementForEntry("count", food, available, zero.value, ctx.newId(), day);
  if (!movement.ok) return err(movement.error);
  if (movement.value === null) return err("nothing-to-finish");
  const written = await recordMovement(ctx, movement.value);
  return written.ok ? ok(movement.value) : written;
}

// ---------------------------------------------------------------------------------------------
// Entering a movement by hand
// ---------------------------------------------------------------------------------------------

export type EntryMode = "count" | "bought" | "waste" | "used";
export type EntryError = "not-a-quantity" | "exceeds-stock" | "unit-needs-size";

const EPSILON = 1e-9;

/** A quantity in the food's basis unit (g or ml), through the food's declared piece or pack size when the unit needs it. */
export function toBasis(food: Food, quantity: Quantity): Result<Quantity, EntryError> {
  const converted = convertQuantity(quantity, food.basis, conversionFor(food, quantity.unit));
  if (converted.ok) return ok(converted.value);
  return err(converted.error === "conversion-required" ? "unit-needs-size" : "not-a-quantity");
}

/**
 * The movement for what the person typed:
 *  - `count`  «I counted this much at home»: a correction by the difference from what the ledger says (null if there is none);
 *  - `bought` a purchase outside the list;
 *  - `waste`  thrown away, which cannot be more than what is at home;
 *  - `used`   «I used / ate this»: a consumption outside the diary, which cannot be more than what is at home either.
 */
export function movementForEntry(
  mode: EntryMode,
  food: Food,
  available: Quantity,
  typed: Quantity,
  id: string,
  day: IsoDate,
  /** Only a purchase has a lot: the day what was bought expires. */
  expiresOn?: IsoDate,
): Result<StockMovement | null, EntryError> {
  const basis = toBasis(food, typed);
  if (!basis.ok) return basis;
  if (mode === "bought") {
    return basis.value.amount > 0 ? ok({ id, foodId: food.id, day, kind: "purchase", quantity: basis.value, ...(expiresOn === undefined ? {} : { expiresOn }) }) : err("not-a-quantity");
  }
  if (mode === "waste" || mode === "used") {
    if (!(basis.value.amount > 0)) return err("not-a-quantity");
    if (basis.value.amount > available.amount + EPSILON) return err("exceeds-stock");
    return ok({ id, foodId: food.id, day, kind: mode === "used" ? "consumption" : "waste", quantity: basis.value });
  }
  const difference = basis.value.amount - available.amount;
  if (Math.abs(difference) <= EPSILON) return ok(null);
  const amount = createQuantity(Math.abs(difference), food.basis);
  if (!amount.ok) return err("not-a-quantity");
  return ok({ id, foodId: food.id, day, kind: difference > 0 ? "correction-add" : "correction-remove", quantity: amount.value });
}

/**
 * «Throw away» what is expiring: one waste movement of the amount the lots say is expired or expiring soon. FEFO takes it from exactly
 * those lots (they are the ones that expire first), and «Annulla» is the usual reversal of the movement.
 */
export async function discardExpiring(ctx: DataContext, advice: UseFirst, day: IsoDate): Promise<Result<StockMovement, string>> {
  const movement: StockMovement = { id: ctx.newId(), foodId: advice.foodId, day, kind: "waste", quantity: advice.quantity };
  const written = await recordMovement(ctx, movement);
  return written.ok ? ok(movement) : written;
}
