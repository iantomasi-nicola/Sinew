import { daysBetween, type IsoDate } from "./calendar";
import {
  convertForSpec,
  effectiveEntries,
  indexLedger,
  isAddition,
  takeAmount,
  type FoodStockSpec,
  type LedgerError,
  type LedgerIndex,
  type PlainMovement,
  type StockMovement,
} from "./ledger";
import { createQuantity, type Quantity, type QuantityError } from "./quantity";
import { err, ok, type Result } from "./result";

/*
  Lots and expiry. A lot is what one addition (a purchase or a count that added food) brought home, with the day it
  expires if the person said so. The lots of a food are a PURE fold over the same ledger as the stock: nothing is
  stored, nothing is written, and the lots always add up to the stock (`stockLevel`).
  FEFO, «first expired, first out»: whatever leaves the stock (eaten, thrown away, counted away) is taken from the lot
  that expires first; a lot with no date is taken after every dated one (nothing says it is about to go bad).
*/

/** A lot is «expiring soon» when it expires within this many days from today (today included). A product choice, not a science one. */
export const EXPIRING_SOON_DAYS = 3;

export type StockLot = Readonly<{
  /** The id of the movement that brought it home. */
  id: string;
  foodId: string;
  acquiredOn: IsoDate;
  expiresOn: IsoDate | null;
  /** What is left of it, in the base unit of the food. Always above zero. */
  remaining: Quantity;
}>;

type Open = {
  id: string;
  foodId: string;
  acquiredOn: IsoDate;
  expiresOn: IsoDate | null;
  left: number;
};

/** FEFO order: earlier expiry first, undated last; then the older lot; then the id, so the order never depends on the input order. */
function fefo(a: Open, b: Open): number {
  if (a.expiresOn !== b.expiresOn) {
    if (a.expiresOn === null) return 1;
    if (b.expiresOn === null) return -1;
    return a.expiresOn < b.expiresOn ? -1 : 1;
  }
  if (a.acquiredOn !== b.acquiredOn) return a.acquiredOn < b.acquiredOn ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The lots of one food at home as of the end of `asOf` (now when omitted), earliest expiry first. */
export function stockLots(movements: readonly StockMovement[], spec: FoodStockSpec, asOf?: IsoDate): Result<readonly StockLot[], LedgerError | QuantityError> {
  const index = indexLedger(movements);
  if (!index.ok) return index;
  return stockLotsIndexed(index.value, spec, asOf);
}

/** Same result as `stockLots` over the movements the index was built from (`indexLedger`): for a screen that asks for every food. */
export function stockLotsIndexed(index: LedgerIndex, spec: FoodStockSpec, asOf?: IsoDate): Result<readonly StockLot[], LedgerError | QuantityError> {
  const entries: readonly PlainMovement[] = index.byFood.get(spec.foodId) ?? [];
  const open: Open[] = [];
  for (const m of effectiveEntries(entries, index.reversedFrom, asOf)) {
    const q = convertForSpec(m.quantity, spec);
    if (!q.ok) return q;
    if (isAddition(m)) {
      open.push({
        id: m.id,
        foodId: m.foodId,
        acquiredOn: m.day,
        expiresOn: m.expiresOn ?? null,
        left: q.value.amount,
      });
      continue;
    }
    let need = q.value.amount;
    for (const lot of [...open].sort(fefo)) {
      if (need <= 0) break;
      const { taken, left } = takeAmount(lot.left, need);
      lot.left = left;
      need -= taken;
    }
  }
  const lots: StockLot[] = [];
  for (const lot of open.sort(fefo)) {
    if (lot.left <= 0) continue;
    const remaining = createQuantity(lot.left, spec.baseUnit);
    if (!remaining.ok) return err(remaining.error);
    lots.push({
      id: lot.id,
      foodId: lot.foodId,
      acquiredOn: lot.acquiredOn,
      expiresOn: lot.expiresOn,
      remaining: remaining.value,
    });
  }
  return ok(lots);
}

export type ExpiryState = "none" | "ok" | "soon" | "expired";

export type ExpiryStatus = Readonly<{
  state: ExpiryState;
  /** Whole days until the expiry day (0 = today, negative = already past); null with no date. */
  daysLeft: number | null;
}>;

/** Where a lot stands today: past its day is «expired», within `soonDays` (today included) is «soon». */
export function expiryStatus(expiresOn: IsoDate | null, today: IsoDate, soonDays: number = EXPIRING_SOON_DAYS): ExpiryStatus {
  if (expiresOn === null) return { state: "none", daysLeft: null };
  const daysLeft = daysBetween(today, expiresOn);
  return {
    state: daysLeft < 0 ? "expired" : daysLeft < soonDays ? "soon" : "ok",
    daysLeft,
  };
}

/** The lots that are expired or expiring soon, the most urgent first. */
export function expiringLots(lots: readonly StockLot[], today: IsoDate, soonDays: number = EXPIRING_SOON_DAYS): readonly StockLot[] {
  return lots
    .filter((lot) => {
      const { state } = expiryStatus(lot.expiresOn, today, soonDays);
      return state === "soon" || state === "expired";
    })
    .sort(fefo2);
}

const fefo2 = (a: StockLot, b: StockLot): number => {
  const byDay = (a.expiresOn ?? "").localeCompare(b.expiresOn ?? "");
  return byDay !== 0 ? byDay : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** What to use first of one food: the amount that is expired or expiring soon, and the earliest day among it. */
export type UseFirst = Readonly<{
  foodId: string;
  quantity: Quantity;
  earliest: IsoDate;
  state: "soon" | "expired";
}>;

/**
 * The advice the meal plan can show («use this first»): one entry per food with lots expiring soon or already expired,
 * the most urgent first. A suggestion only: nothing is added to the plan by it.
 */
export function useFirst(lots: readonly StockLot[], today: IsoDate, soonDays: number = EXPIRING_SOON_DAYS): readonly UseFirst[] {
  const byFood = new Map<
    string,
    {
      amount: number;
      earliest: IsoDate;
      unit: Quantity["unit"];
      state: "soon" | "expired";
    }
  >();
  for (const lot of expiringLots(lots, today, soonDays)) {
    if (lot.expiresOn === null) continue;
    const state = expiryStatus(lot.expiresOn, today, soonDays).state === "expired" ? "expired" : "soon";
    const held = byFood.get(lot.foodId);
    if (held === undefined)
      byFood.set(lot.foodId, {
        amount: lot.remaining.amount,
        earliest: lot.expiresOn,
        unit: lot.remaining.unit,
        state,
      });
    else {
      held.amount += lot.remaining.amount;
      if (state === "expired") held.state = "expired";
    }
  }
  const out: UseFirst[] = [];
  for (const [foodId, v] of byFood) {
    const quantity = createQuantity(v.amount, v.unit);
    if (quantity.ok)
      out.push({
        foodId,
        quantity: quantity.value,
        earliest: v.earliest,
        state: v.state,
      });
  }
  return out.sort((a, b) => (a.earliest < b.earliest ? -1 : a.earliest > b.earliest ? 1 : a.foodId < b.foodId ? -1 : 1));
}
