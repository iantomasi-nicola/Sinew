import { addDays, daysBetween, type IsoDate } from "./calendar";
import { conversionFor, type Food } from "./food";
import type { FoodStockSpec, StockMovement } from "./ledger";
import { costOf, sumCosts, type Cost, type Currency, type Money, type MoneyError, type Price, type PriceError } from "./money";
import type { FoodProjection } from "./projection";
import { convertQuantity, createQuantity, type Conversion, type Quantity, type QuantityError } from "./quantity";
import { err, ok, type Result } from "./result";

/**
 * The shopping list is a pure view over projections: it reads the plan against the stock and writes nothing.
 * Only a recorded purchase (a ledger movement) changes what is at home.
 */

export type ShoppingError = PriceError | MoneyError | QuantityError | "unknown-food" | "invalid-quantity" | "invalid-id" | "invalid-name" | "invalid-repeat";

/** What is actually bought. With a pack size it is a whole number of packs; otherwise the exact quantity. */
export type Purchase = Readonly<{
  /** Whole packs to buy; null when the food has no pack size. */
  packs: number | null;
  /** What ends up at home, in the base unit of the projection (packs times pack size when there are packs). */
  quantity: Quantity;
  /** Bought beyond need: `quantity` minus `toBuy`. Zero without packs, always less than one pack with them. */
  leftover: Quantity;
}>;

export type ShoppingRow = Readonly<{
  foodId: string;
  /** Planned in the period (base unit). */
  needed: Quantity;
  /** Covered by what is at home. */
  covered: Quantity;
  /** Missing, to buy (base unit). Always above zero in a list row. */
  toBuy: Quantity;
  firstShortfall: IsoDate | null;
  purchase: Purchase;
  /** Price of what is really bought (whole packs when there are packs); null without a price. */
  cost: Cost | null;
}>;

/** A food the plan needs but the house already covers: not in the list, but shown so the user knows why. */
export type CoveredRow = Readonly<{
  foodId: string;
  needed: Quantity;
  covered: Quantity;
  firstShortfall: IsoDate | null;
  fullyCovered: boolean;
}>;

export type ShoppingList = Readonly<{
  rows: readonly ShoppingRow[];
  coveredByHome: readonly CoveredRow[];
  /** Food ids to buy for which there is no price: their cost is unknown, never zero. */
  missingPrice: readonly string[];
}>;

export type ShoppingTotal = Readonly<{
  cost: Cost;
  /** True when at least one row has no price: the total is a lower bound. */
  partial: boolean;
  missingPrice: readonly string[];
}>;

/** Tolerance for decimal noise in pack counts (1000 g against a 0.5 kg pack). */
const EPSILON = 1e-9;

/** Smallest whole number of packs (at least one) that holds `ratio` packs' worth: a ceiling without Math. */
function wholePacks(ratio: number): number {
  const whole = ratio - (ratio % 1);
  const packs = ratio - whole > EPSILON ? whole + 1 : whole;
  return packs < 1 ? 1 : packs;
}

function purchaseFor(food: Food, toBuy: Quantity): Result<Purchase, ShoppingError> {
  const pack = food.packSize;
  const zero = createQuantity(0, toBuy.unit);
  if (!zero.ok) return zero;
  if (pack === null) return ok({ packs: null, quantity: toBuy, leftover: zero.value });

  const conversion = conversionFor(food, toBuy.unit);
  const needInPack = convertQuantity(toBuy, pack.unit, conversion);
  if (!needInPack.ok) return needInPack;
  const packs = wholePacks(needInPack.value.amount / pack.amount);
  const bought = createQuantity(packs * pack.amount, pack.unit);
  if (!bought.ok) return bought;
  const inBase = convertQuantity(bought.value, toBuy.unit, conversion);
  if (!inBase.ok) return inBase;
  const extra = inBase.value.amount - toBuy.amount;
  const leftover = createQuantity(extra > 0 ? extra : 0, toBuy.unit);
  if (!leftover.ok) return leftover;
  return ok({ packs, quantity: inBase.value, leftover: leftover.value });
}

/** Price of a quantity, trying the food's declared conversion for the quantity and for the price reference. */
function priceOf(food: Food, price: Price, quantity: Quantity): Result<Cost, ShoppingError> {
  const candidates: (Conversion | undefined)[] = [undefined, conversionFor(food, quantity.unit), conversionFor(food, price.per.unit)];
  let last: Result<Cost, PriceError> = err("conversion-required");
  for (const conversion of candidates) {
    last = costOf(price, quantity, conversion);
    if (last.ok) return last;
  }
  return last;
}

function compareId(a: { foodId: string }, b: { foodId: string }): number {
  return a.foodId < b.foodId ? -1 : a.foodId > b.foodId ? 1 : 0;
}

export function buildShoppingList(
  projections: readonly FoodProjection[],
  foods: ReadonlyMap<string, Food>,
  prices: ReadonlyMap<string, Price>,
): Result<ShoppingList, ShoppingError> {
  const rows: ShoppingRow[] = [];
  const coveredByHome: CoveredRow[] = [];
  const missingPrice: string[] = [];

  for (const projection of projections) {
    const food = foods.get(projection.foodId);
    if (food === undefined) return err("unknown-food");

    if (projection.toBuy.amount <= 0) {
      coveredByHome.push({
        foodId: projection.foodId,
        needed: projection.planned,
        covered: projection.covered,
        firstShortfall: projection.firstShortfall,
        fullyCovered: projection.covered.amount >= projection.planned.amount,
      });
      continue;
    }

    const purchase = purchaseFor(food, projection.toBuy);
    if (!purchase.ok) return purchase;

    const price = prices.get(projection.foodId);
    let cost: Cost | null = null;
    if (price === undefined) {
      missingPrice.push(projection.foodId);
    } else {
      const priced = priceOf(food, price, purchase.value.quantity);
      if (!priced.ok) return priced;
      cost = priced.value;
    }

    rows.push({
      foodId: projection.foodId,
      needed: projection.planned,
      covered: projection.covered,
      toBuy: projection.toBuy,
      firstShortfall: projection.firstShortfall,
      purchase: purchase.value,
      cost,
    });
  }

  rows.sort(compareId);
  coveredByHome.sort(compareId);
  missingPrice.sort();
  return ok({ rows, coveredByHome, missingPrice });
}

/** Total of the priced rows. A row without a price makes the total partial, never free. */
export function shoppingTotal(list: ShoppingList, currency: Currency): Result<ShoppingTotal, ShoppingError> {
  const costs: Cost[] = [];
  for (const row of list.rows) if (row.cost !== null) costs.push(row.cost);
  const total = sumCosts(costs, currency);
  if (!total.ok) return total;
  return ok({ cost: total.value, partial: list.missingPrice.length > 0, missingPrice: list.missingPrice });
}

/** Something to buy that is not food (detergent, bin bags). */
export type ExtraItem = Readonly<{
  id: string;
  name: string;
  expectedPrice?: Money;
  repeatEveryDays?: number;
}>;

/**
 * How one food is counted at home: in its basis unit, with its declared piece size and pack size, so that
 * "2 eggs", "1 pack" and "120 g" are the same stock.
 */
export function stockSpecOf(food: Food): FoodStockSpec {
  const conversions = [conversionFor(food, "piece"), conversionFor(food, "pack")].flatMap((c) => (c === undefined ? [] : [c]));
  return conversions.length === 0 ? { foodId: food.id, baseUnit: food.basis } : { foodId: food.id, baseUnit: food.basis, conversions };
}

const MAX_EXTRA_NAME = 120;
const MAX_REPEAT_DAYS = 3650;

/** A checked extra: a named thing to buy, with an optional expected price and an optional repeat interval in whole days. */
export function createExtraItem(input: ExtraItem): Result<ExtraItem, ShoppingError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name === "" || name.length > MAX_EXTRA_NAME) return err("invalid-name");
  if (input.repeatEveryDays !== undefined && (!Number.isSafeInteger(input.repeatEveryDays) || input.repeatEveryDays < 1 || input.repeatEveryDays > MAX_REPEAT_DAYS)) return err("invalid-repeat");
  return ok(Object.freeze({
    id: input.id,
    name,
    ...(input.expectedPrice === undefined ? {} : { expectedPrice: input.expectedPrice }),
    ...(input.repeatEveryDays === undefined ? {} : { repeatEveryDays: input.repeatEveryDays }),
  }));
}

/**
 * Due when never bought, or when at least `repeatEveryDays` days have passed since the last purchase
 * (bought on the 1st with repeat 7 is due again on the 8th).
 * Without a repeat interval, an extra that was already bought is not due again.
 */
export function dueExtras(extras: readonly ExtraItem[], lastBought: ReadonlyMap<string, IsoDate>, today: IsoDate): ExtraItem[] {
  return extras.filter((extra) => {
    const last = lastBought.get(extra.id);
    if (last === undefined) return true;
    // A repeat interval that is not a whole number of days (zero, negative, fractional, NaN) means "no repeat", never "always due".
    const every = extra.repeatEveryDays;
    if (every === undefined || !Number.isSafeInteger(every) || every < 1) return false;
    return daysBetween(last, today) >= every;
  });
}

/** The day an extra bought on `lastBought` is due again (`dueExtras` agrees: due on that day, not before); `null` when it never repeats or was never bought. */
export function nextDueDay(extra: ExtraItem, lastBought: IsoDate | undefined): IsoDate | null {
  const every = extra.repeatEveryDays;
  if (lastBought === undefined || every === undefined || !Number.isSafeInteger(every) || every < 1) return null;
  return addDays(lastBought, every);
}

/** Records buying `boughtQuantity` of a list row. Undo it with `reversalMovement`. */
export function purchaseMovement(
  id: string,
  row: Pick<ShoppingRow, "foodId">,
  boughtQuantity: Quantity,
  day: IsoDate,
  paid?: Money,
): Result<StockMovement, ShoppingError> {
  if (!(boughtQuantity.amount > 0)) return err("invalid-quantity");
  return ok({
    id,
    foodId: row.foodId,
    day,
    kind: "purchase",
    quantity: boughtQuantity,
    ...(paid === undefined ? {} : { paid }),
  });
}
