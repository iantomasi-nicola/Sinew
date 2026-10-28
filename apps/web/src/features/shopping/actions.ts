import {
  foodPriceToData,
  movementToData,
  plannedToData,
  removeRecord,
  putRecord,
  shoppingExtraToData,
  type DataContext,
} from "@sinew/data";
import {
  createExtraItem,
  createPrice,
  createQuantity,
  err,
  ok,
  purchaseMovement,
  type ExtraItem,
  type Food,
  type IsoDate,
  type Money,
  type PlannedConsumption,
  type Quantity,
  type Result,
  type ShoppingRow,
  type StockMovement,
  type Unit,
} from "@sinew/domain";
import { priceIdFor, purchaseIdFor, putRecords, type Item } from "../pantry/actions";
import type { Kitchen } from "../pantry/kitchen";

/*
  What the shopping list writes. Ticking a purchase is ONE atomic write: the purchase movement in the ledger, plus the
  shopping wishes it satisfies marked as fulfilled by it. Undoing it is a reversal movement (see `undoMovement`); the wishes
  need no second write, because a wish whose purchase was undone counts again (`openWishes`).
*/

export interface Bought {
  readonly purchaseId: string;
}

/**
 * Tick a row: the quantity actually bought (whole packs when the food has a pack size) enters the stock. The id comes
 * from the food, the day and the n-th purchase of that day, so two devices ticking the same row write the same record.
 * `paid` is recorded only when the price is a real one: an estimate is never written down as money spent.
 */
export async function buyRow(
  ctx: DataContext,
  kitchen: Kitchen,
  movements: readonly StockMovement[],
  row: ShoppingRow,
): Promise<Result<Bought, string>> {
  const today = kitchen.today;
  const ordinal = movements.filter((m) => m.kind === "purchase" && m.foodId === row.foodId && m.day === today).length;
  const id = purchaseIdFor(row.foodId, today, ordinal);
  const paid = row.cost !== null && !row.cost.estimated ? row.cost.money : undefined;
  const movement = purchaseMovement(id, row, row.purchase.quantity, today, paid);
  if (!movement.ok) return err(movement.error);
  const items: Item[] = [{ collection: "stock_movements", id, data: movementToData({ ...movement.value, recordedAt: ctx.now() }) }];
  for (const wish of kitchen.openWishes.get(row.foodId) ?? []) {
    items.push({ collection: "planned_consumption", id: wish.id, data: plannedToData({ ...wish, fulfilledBy: id }) });
  }
  const written = await putRecords(ctx, items);
  return written.ok ? ok({ purchaseId: id }) : written;
}

/** Add a food to the list by hand: a shopping wish dated today, which stays until it is bought or taken off. */
export async function addWish(ctx: DataContext, food: Food, quantity: Quantity, today: IsoDate): Promise<Result<PlannedConsumption, string>> {
  const wish: PlannedConsumption = { id: ctx.newId(), foodId: food.id, day: today, quantity };
  const written = await putRecords(ctx, [{ collection: "planned_consumption", id: wish.id, data: plannedToData(wish) }]);
  return written.ok ? ok(wish) : written;
}

export async function removeWishes(ctx: DataContext, wishes: readonly PlannedConsumption[]): Promise<Result<true, string>> {
  for (const wish of wishes) {
    const removed = await removeRecord(ctx, { collection: "planned_consumption", id: wish.id });
    if (!removed.ok && removed.error.code !== "not-found") return err(removed.error.code);
  }
  return ok(true);
}

export async function saveExtra(ctx: DataContext, extra: ExtraItem): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "shopping_extras", id: extra.id }, shoppingExtraToData(extra));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

export async function addExtra(ctx: DataContext, name: string, expectedPrice: Money | null): Promise<Result<ExtraItem, string>> {
  const made = createExtraItem({ id: ctx.newId(), name, ...(expectedPrice === null ? {} : { expectedPrice }) });
  if (!made.ok) return err(made.error);
  const saved = await saveExtra(ctx, made.value);
  return saved.ok ? ok(made.value) : saved;
}

/** An extra that is bought is done: its record is deleted (a tombstone, so other devices learn of it). Putting it back is the undo. */
export async function buyExtra(ctx: DataContext, extra: ExtraItem): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection: "shopping_extras", id: extra.id });
  if (removed.ok || removed.error.code === "not-found") return ok(true);
  return err(removed.error.code);
}

/** The price the person typed for a food, per one unit of reference. It replaces the food's current price record. */
export async function savePrice(ctx: DataContext, food: Food, money: Money, per: Unit, today: IsoDate): Promise<Result<true, string>> {
  const reference = createQuantity(1, per);
  if (!reference.ok) return err(reference.error);
  const price = createPrice(money, reference.value, "user", today, true);
  if (!price.ok) return err(price.error);
  const id = priceIdFor(food.id);
  const written = await putRecords(ctx, [{ collection: "food_prices", id, data: foodPriceToData({ id, foodId: food.id, price: price.value }) }]);
  return written.ok ? ok(true) : written;
}
