import type { ExtraPurchase, FoodPrice } from "@sinew/data";
import {
  addDays,
  addMoney,
  buildShoppingList,
  dueExtras,
  conversionFor,
  createMoney,
  fromDayNumber,
  indexLedger,
  isIsoDate,
  projectIndexed,
  shoppingTotal,
  splitPlan,
  stockLevelIndexed,
  stockLotsIndexed,
  useFirst,
  toPlannedConsumption,
  type Cost,
  type CoveredRow,
  type ExtraItem,
  type Food,
  type FoodStockSpec,
  type IsoDate,
  type MealLogEntry,
  type Money,
  type PlanItem,
  type PlannedConsumption,
  type Price,
  type Quantity,
  type Recipe,
  type ShoppingList,
  type ShoppingRow,
  type StockLot,
  type StockMovement,
  type UseFirst,
} from "@sinew/domain";
import type { Unreadable } from "./read";

/*
  The model shared by Pantry and Shopping. It is a PURE view: it reads what the store holds (foods, ledger movements,
  meal plan, recipes, shopping wishes, prices, extras) and computes what is at home, what the plan reserves and what to
  buy, by calling the projections of `@sinew/domain`. It never writes, and nothing it returns is stored.
  The only thing added here is fault isolation: one food or one row that cannot be calculated becomes a `Problem` shown
  to the person, and every other food still works.
*/

/** The one currency of the app for now (there is no currency setting yet). */
export const CURRENCY = "EUR" as const;

/** How far ahead the plan is read when nothing else is chosen. */
export const DEFAULT_DAYS = 7;

export type Problem =
  | { readonly kind: "unreadable"; readonly row: Unreadable }
  | { readonly kind: "recipe-missing"; readonly itemId: string; readonly recipeId: string }
  | { readonly kind: "food-missing"; readonly foodId: string }
  | { readonly kind: "ledger"; readonly movementId: string; readonly reason: "unknown-target" | "reversal-of-reversal" }
  | { readonly kind: "stock"; readonly foodId: string; readonly reason: string }
  | { readonly kind: "price"; readonly foodId: string; readonly reason: string }
  | { readonly kind: "total"; readonly reason: string };

/** Everything the model reads, already turned into domain values by the bridges. */
export interface KitchenData {
  readonly foods: readonly Food[];
  readonly movements: readonly StockMovement[];
  readonly plan: readonly PlanItem[];
  readonly recipes: readonly Recipe[];
  /** Things added to the shopping list by hand (planned consumption not tied to a meal). */
  readonly wishes: readonly PlannedConsumption[];
  readonly log: readonly MealLogEntry[];
  readonly prices: readonly FoodPrice[];
  readonly extras: readonly ExtraItem[];
  /** The last purchase of each extra (one record per extra): what lets a bought extra come back after its interval. */
  readonly extraPurchases?: readonly ExtraPurchase[];
  readonly unreadable: readonly Unreadable[];
}

export interface FoodState {
  readonly food: Food;
  /** At home today, never negative. */
  readonly available: Quantity;
  /** Eaten or thrown away beyond what the ledger says was there: a purchase nobody recorded. */
  readonly unaccounted: Quantity;
  /** What the plan will take from the stock in the window; null if it could not be calculated. */
  readonly reserved: Quantity | null;
  /** What is missing for the plan in the window; null if it could not be calculated. */
  readonly toBuy: Quantity | null;
  readonly firstShortfall: IsoDate | null;
}

/** The day the stock runs out by the plan: only when something is at home and the plan reaches the end of it, never an invented date. */
export const endsOn = (s: FoodState): IsoDate | null => (s.available.amount > 0 ? s.firstShortfall : null);

export interface GrandTotal {
  readonly money: Money;
  /** True when any part comes from an estimated price or from the expected price of an extra. */
  readonly estimated: boolean;
  /** Rows (foods and extras) without a price: the total is a lower bound while this is above zero. */
  readonly missing: number;
}

export interface Kitchen {
  readonly today: IsoDate;
  readonly until: IsoDate;
  readonly foods: ReadonlyMap<string, Food>;
  readonly states: readonly FoodState[];
  readonly list: ShoppingList;
  /** Wishes that still count, by id: the ones a purchase will fulfil. */
  readonly openWishes: ReadonlyMap<string, readonly PlannedConsumption[]>;
  readonly prices: ReadonlyMap<string, Price>;
  /** The extras still to buy: never bought, or bought long enough ago for their repeat interval (`dueExtras`). */
  readonly extras: readonly ExtraItem[];
  /** The last purchase of each extra, by extra id. */
  readonly extraLast: ReadonlyMap<string, ExtraPurchase>;
  /** Extras ticked today, with the purchase that the undo takes back. */
  readonly extrasBoughtToday: readonly { readonly extra: ExtraItem; readonly purchase: ExtraPurchase }[];
  readonly grandTotal: GrandTotal | null;
  /** Per food, the part of the stock that is expired or expires within `EXPIRING_SOON_DAYS`, most urgent first (the same lots FEFO would eat first). */
  readonly useFirst: readonly UseFirst[];
  /** Number of foods the plan (or a wish) asks for in the window. Zero means nothing to build a list from. */
  readonly plannedFoods: number;
  readonly problems: readonly Problem[];
}

// ---------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------

const MS_PER_DAY = 86_400_000;

/** The calendar day of an instant in the person's own time zone: the domain never reads the clock, the screen passes the day in. */
export function todayOf(epochMs: number): IsoDate {
  const date = new Date(epochMs);
  const text = `${String(date.getFullYear()).padStart(4, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return isIsoDate(text) ? text : fromDayNumber(Math.floor(epochMs / MS_PER_DAY));
}

// ---------------------------------------------------------------------------------------------
// Counting a food at home
// ---------------------------------------------------------------------------------------------

/** How one food is counted: in its basis unit, with its declared piece and pack sizes so that «2 eggs», «1 pack» and «120 g» are the same stock. */
export function stockSpec(food: Food): FoodStockSpec {
  const conversions = [conversionFor(food, "piece"), conversionFor(food, "pack")].flatMap((c) => (c === undefined ? [] : [c]));
  return conversions.length === 0 ? { foodId: food.id, baseUnit: food.basis } : { foodId: food.id, baseUnit: food.basis, conversions };
}

/**
 * The ledger as the projections want it. A reversal whose target is missing (not synced yet) or is itself a reversal
 * would make every food fail, so it is set aside and reported.
 * The order inside a day is the domain's concern (day, recordedAt, additions first, id), not this function's.
 */
export function sanitizeLedger(movements: readonly StockMovement[]): { readonly movements: readonly StockMovement[]; readonly problems: readonly Problem[] } {
  const byId = new Map(movements.map((m) => [m.id, m]));
  const kept: StockMovement[] = [];
  const problems: Problem[] = [];
  for (const movement of movements) {
    if (movement.kind === "reversal") {
      const target = byId.get(movement.reverses);
      if (target === undefined) {
        problems.push({ kind: "ledger", movementId: movement.id, reason: "unknown-target" });
        continue;
      }
      if (target.kind === "reversal") {
        problems.push({ kind: "ledger", movementId: movement.id, reason: "reversal-of-reversal" });
        continue;
      }
    }
    kept.push(movement);
  }
  return { movements: kept, problems };
}

/** The ids of the movements that have been undone. */
export function reversedIds(movements: readonly StockMovement[]): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const movement of movements) if (movement.kind === "reversal") ids.add(movement.reverses);
  return ids;
}

// ---------------------------------------------------------------------------------------------
// What is still wanted
// ---------------------------------------------------------------------------------------------

/**
 * Shopping wishes that still count. A wish added in the past is still wanted today (it stays until it is bought), so it
 * counts from today. A wish whose `fulfilledBy` is a purchase stops counting, and counts again if that purchase is undone:
 * the undo is a ledger fact, so it needs no second write.
 */
export function openWishes(wishes: readonly PlannedConsumption[], movements: readonly StockMovement[], today: IsoDate): readonly PlannedConsumption[] {
  const byId = new Map(movements.map((m) => [m.id, m]));
  const undone = reversedIds(movements);
  const open: PlannedConsumption[] = [];
  for (const wish of wishes) {
    if (wish.fulfilledBy !== undefined) {
      const by = byId.get(wish.fulfilledBy);
      const reopened = by !== undefined && by.kind === "purchase" && undone.has(by.id);
      if (!reopened) continue;
    }
    open.push({ id: wish.id, foodId: wish.foodId, day: wish.day < today ? today : wish.day, quantity: wish.quantity });
  }
  return open;
}

/** The current price of each food: when a food has several records (two devices), the newest wins. */
export function currentPrices(records: readonly FoodPrice[]): ReadonlyMap<string, Price> {
  const best = new Map<string, FoodPrice>();
  for (const record of records) {
    const held = best.get(record.foodId);
    const newer = held === undefined || record.price.asOf > held.price.asOf || (record.price.asOf === held.price.asOf && record.id > held.id);
    if (newer) best.set(record.foodId, record);
  }
  return new Map([...best].map(([foodId, record]) => [foodId, record.price]));
}

function describe(error: unknown): string {
  return typeof error === "string" ? error : "unknown";
}

// ---------------------------------------------------------------------------------------------
// The kitchen
// ---------------------------------------------------------------------------------------------

/** The whole picture for a window of `days` days starting today (both ends included). */
export function computeKitchen(data: KitchenData, today: IsoDate, days: number): Kitchen {
  const until = addDays(today, days - 1);
  const problems: Problem[] = data.unreadable.map((row) => ({ kind: "unreadable", row }));

  const foods = new Map(data.foods.map((food) => [food.id, food]));
  const recipes = new Map(data.recipes.map((recipe) => [recipe.id, recipe]));
  const ledger = sanitizeLedger(data.movements);
  problems.push(...ledger.problems);

  // What the meal plan intends, one entry per ingredient. A plan item that cannot be read leaves out only itself.
  const fulfilled = new Map<string, string>();
  for (const entry of data.log) if (entry.plannedItemId !== undefined) fulfilled.set(entry.plannedItemId, entry.id);
  const planned: PlannedConsumption[] = [];
  for (const item of data.plan) {
    if (item.ref.kind === "recipe" && !recipes.has(item.ref.recipeId)) {
      problems.push({ kind: "recipe-missing", itemId: item.id, recipeId: item.ref.recipeId });
      continue;
    }
    const entries = toPlannedConsumption([item], recipes, fulfilled);
    if (entries.ok) planned.push(...entries.value);
  }
  const wishes = openWishes(data.wishes, ledger.movements, today);
  const openByFood = new Map<string, PlannedConsumption[]>();
  const wishIds = new Set(wishes.map((w) => w.id));
  for (const original of data.wishes) {
    if (!wishIds.has(original.id)) continue;
    openByFood.set(original.foodId, [...(openByFood.get(original.foodId) ?? []), original]);
  }
  const wanted: PlannedConsumption[] = [];
  const unknownFoods = new Set<string>();
  for (const entry of [...planned, ...wishes]) {
    if (foods.has(entry.foodId)) wanted.push(entry);
    else unknownFoods.add(entry.foodId);
  }
  for (const foodId of [...unknownFoods].sort()) problems.push({ kind: "food-missing", foodId });

  const prices = currentPrices(data.prices);
  const states: FoodState[] = [];
  const rows: ShoppingRow[] = [];
  const covered: CoveredRow[] = [];
  const missingPrice: string[] = [];
  const lots: StockLot[] = [];

  // The ledger is checked and split by food ONCE, the plan too: every food then reads only its own movements and entries
  // (checking the whole ledger three times per food made the pantry O(foods × movements): seconds with 5 000 foods, SNW-7502).
  const index = indexLedger(ledger.movements);
  const byFood = splitPlan(wanted, today, until);
  for (const food of data.foods) {
    const spec = stockSpec(food);
    if (!index.ok) {
      problems.push({ kind: "stock", foodId: food.id, reason: describe(index.error) });
      continue;
    }
    const level = stockLevelIndexed(index.value, spec, today);
    if (!level.ok) {
      problems.push({ kind: "stock", foodId: food.id, reason: describe(level.error) });
      continue;
    }
    const foodLots = stockLotsIndexed(index.value, spec, today);
    if (foodLots.ok) lots.push(...foodLots.value);
    const projection = projectIndexed(spec, index.value, byFood, today, until);
    if (!projection.ok) {
      problems.push({ kind: "stock", foodId: food.id, reason: describe(projection.error) });
      states.push({ food, available: level.value.available, unaccounted: level.value.unaccounted, reserved: null, toBuy: null, firstShortfall: null });
      continue;
    }
    const p = projection.value;
    states.push({ food, available: level.value.available, unaccounted: level.value.unaccounted, reserved: p.covered, toBuy: p.toBuy, firstShortfall: p.firstShortfall });
    if (p.days.length === 0) continue;

    // One food at a time, so a price that cannot be applied to this food does not take the whole list down.
    let built = buildShoppingList([p], foods, prices);
    if (!built.ok) {
      problems.push({ kind: "price", foodId: food.id, reason: describe(built.error) });
      built = buildShoppingList([p], foods, new Map());
    }
    if (!built.ok) {
      problems.push({ kind: "stock", foodId: food.id, reason: describe(built.error) });
      continue;
    }
    rows.push(...built.value.rows);
    covered.push(...built.value.coveredByHome);
    missingPrice.push(...built.value.missingPrice);
  }

  const extraLast = new Map<string, ExtraPurchase>();
  for (const purchase of data.extraPurchases ?? []) {
    const held = extraLast.get(purchase.extraId);
    // The newest day wins; on the same day the smaller id, so the answer never depends on the order of the records.
    if (held === undefined || purchase.day > held.day || (purchase.day === held.day && purchase.id < held.id)) extraLast.set(purchase.extraId, purchase);
  }
  const dueNow = dueExtras(data.extras, new Map([...extraLast].map(([id, purchase]) => [id, purchase.day])), today);

  const list: ShoppingList = { rows, coveredByHome: covered, missingPrice };
  const total = shoppingTotal(list, CURRENCY);
  if (!total.ok) problems.push({ kind: "total", reason: describe(total.error) });

  return {
    today,
    until,
    foods,
    states,
    list,
    openWishes: openByFood,
    prices,
    extras: dueNow,
    extraLast,
    extrasBoughtToday: data.extras.flatMap((extra) => {
      const purchase = extraLast.get(extra.id);
      return purchase !== undefined && purchase.day === today ? [{ extra, purchase }] : [];
    }),
    grandTotal: grandTotal(list, total.ok ? total.value.cost : null, dueNow),
    useFirst: useFirst(lots, today),
    plannedFoods: rows.length + covered.length,
    problems,
  };
}

/** Foods plus the expected price of extras. An extra's expected price is a guess by nature, so it makes the total «estimated». */
function grandTotal(list: ShoppingList, foodsCost: Cost | null, extras: readonly ExtraItem[]): GrandTotal | null {
  const pricedExtras = extras.flatMap((extra) => (extra.expectedPrice !== undefined && extra.expectedPrice.currency === CURRENCY ? [extra.expectedPrice] : []));
  const pricedFoods = list.rows.length - list.missingPrice.length;
  if (pricedFoods === 0 && pricedExtras.length === 0) return null;
  let money = createMoney(0, CURRENCY);
  if (foodsCost !== null && pricedFoods > 0 && money.ok) money = addMoney(money.value, foodsCost.money);
  for (const expected of pricedExtras) if (money.ok) money = addMoney(money.value, expected);
  if (!money.ok) return null;
  return {
    money: money.value,
    estimated: (foodsCost !== null && pricedFoods > 0 && foodsCost.estimated) || pricedExtras.length > 0,
    missing: list.missingPrice.length + (extras.length - pricedExtras.length),
  };
}
