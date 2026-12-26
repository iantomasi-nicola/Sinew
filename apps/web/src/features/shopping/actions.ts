import {
  extraPurchaseToData,
  foodPriceToData,
  movementToData,
  nameUuid,
  plannedToData,
  removeRecord,
  putRecord,
  shoppingExtraToData,
  type DataContext,
  type ExtraPurchase,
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
  type Supplement,
  type Unit,
} from "@sinew/domain";
import { extraPurchaseIdFor, priceIdFor, SHOPPING_NAMESPACE, purchaseIdFor, putRecords, type Item } from "../pantry/actions";
import type { Kitchen } from "../pantry/kitchen";
import type { ActualPurchase } from "./purchase";

/*
  What the shopping list writes. Ticking a purchase is ONE atomic write: the purchase movement in the ledger, plus the
  shopping wishes it satisfies marked as fulfilled by it. Undoing it is a reversal movement (see `undoMovement`); the wishes
  need no second write, because a wish whose purchase was undone counts again (`openWishes`).
*/

export interface Bought {
  readonly purchaseId: string;
}

/**
 * Tick a row: what was really bought (see `actualPurchase`) enters the stock. The id comes from the food, the day and
 * the n-th purchase of that day, so two devices ticking the same row write the same record. ONE atomic write: the
 * purchase, the price the receipt shows (an observation entered by the person) and, only when the purchase covers all
 * that was missing, the wishes it satisfies. A partial purchase leaves the rest of the row (and its wishes) in the list.
 */
export async function buyRow(
  ctx: DataContext,
  kitchen: Kitchen,
  movements: readonly StockMovement[],
  row: ShoppingRow,
  actual: ActualPurchase,
): Promise<Result<Bought, string>> {
  const today = kitchen.today;
  const ordinal = movements.filter((m) => m.kind === "purchase" && m.foodId === row.foodId && m.day === today).length;
  const id = purchaseIdFor(row.foodId, today, ordinal);
  const movement = purchaseMovement(id, row, actual.quantity, today, actual.paid ?? undefined);
  if (!movement.ok) return err(movement.error);
  const items: Item[] = [{ collection: "stock_movements", id, data: movementToData({ ...movement.value, recordedAt: ctx.now() }) }];
  if (actual.observed !== null) {
    const price = createPrice(actual.observed.money, actual.observed.per, "user", today, true);
    if (!price.ok) return err(price.error);
    const priceId = priceIdFor(row.foodId);
    items.push({ collection: "food_prices", id: priceId, data: foodPriceToData({ id: priceId, foodId: row.foodId, price: price.value }) });
  }
  if (actual.complete) {
    for (const wish of kitchen.openWishes.get(row.foodId) ?? []) {
      items.push({ collection: "planned_consumption", id: wish.id, data: plannedToData({ ...wish, fulfilledBy: id }) });
    }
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

/** The id of the extra that stands for a supplement to buy again: the same supplement is never two extras, on one device or two. */
export const supplementExtraIdFor = (supplementId: string): string => nameUuid(SHOPPING_NAMESPACE, `supplement-extra:${supplementId}`);

/** «Buy it again»: the supplement becomes an extra of the list under its own derived id. */
export async function addSupplementExtra(ctx: DataContext, supplement: Supplement): Promise<Result<ExtraItem, string>> {
  const made = createExtraItem({ id: supplementExtraIdFor(supplement.id), name: supplement.name });
  if (!made.ok) return err(made.error);
  const saved = await saveExtra(ctx, made.value);
  return saved.ok ? ok(made.value) : saved;
}

export async function removeExtra(ctx: DataContext, id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(ctx, { collection: "shopping_extras", id });
  return removed.ok || removed.error.code === "not-found" ? ok(true) : err(removed.error.code);
}

export async function saveExtra(ctx: DataContext, extra: ExtraItem): Promise<Result<true, string>> {
  const written = await putRecord(ctx, { collection: "shopping_extras", id: extra.id }, shoppingExtraToData(extra));
  if (written.ok) return ok(true);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

export async function addExtra(ctx: DataContext, name: string, expectedPrice: Money | null, repeatEveryDays: number | null = null): Promise<Result<ExtraItem, string>> {
  const made = createExtraItem({ id: ctx.newId(), name, ...(expectedPrice === null ? {} : { expectedPrice }), ...(repeatEveryDays === null ? {} : { repeatEveryDays }) });
  if (!made.ok) return err(made.error);
  const saved = await saveExtra(ctx, made.value);
  return saved.ok ? ok(made.value) : saved;
}

/**
 * Ticking an extra does not delete it: it writes the purchase of that day, so a repeating extra comes back when its interval has passed
 * (dueExtras), says when it was last bought, and what was paid stays in the history. The amount is the extra's expected price, marked as such
 * (an estimate: the person can type what they really paid in the spending screen). Ticking again the same day rewrites the same record and
 * keeps an amount that was already typed. `sameDay` is the record the extra already has for today, if any (an older version's included).
 */
export async function buyExtra(ctx: DataContext, extra: ExtraItem, today: IsoDate, sameDay?: ExtraPurchase): Promise<Result<ExtraPurchase, string>> {
  const paid = sameDay?.paid !== undefined ? { paid: sameDay.paid, ...(sameDay.paidSource === undefined ? {} : { paidSource: sameDay.paidSource }) } : extra.expectedPrice === undefined ? {} : { paid: extra.expectedPrice, paidSource: "expected" as const };
  const purchase: ExtraPurchase = { id: sameDay?.id ?? extraPurchaseIdFor(extra.id, today), extraId: extra.id, day: today, ...paid };
  const written = await putRecord(ctx, { collection: "extra_purchases", id: purchase.id }, extraPurchaseToData(purchase));
  if (written.ok) return ok(purchase);
  return err(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
}

/** Takes back a tick: today's record goes back to what it was (`previous`, when ticked twice the same day) or is removed, so the extra is to buy again. */
export async function undoBuyExtra(ctx: DataContext, extra: ExtraItem, previous: ExtraPurchase | undefined, today: IsoDate): Promise<Result<true, string>> {
  const id = previous?.id ?? extraPurchaseIdFor(extra.id, today);
  if (previous !== undefined) {
    const restored = await putRecord(ctx, { collection: "extra_purchases", id }, extraPurchaseToData(previous));
    return restored.ok ? ok(true) : err(restored.error.code === "invalid-record" ? restored.error.reason : restored.error.code);
  }
  const removed = await removeRecord(ctx, { collection: "extra_purchases", id });
  return removed.ok || removed.error.code === "not-found" ? ok(true) : err(removed.error.code);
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
