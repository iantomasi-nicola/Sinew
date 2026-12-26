import type { IsoDate } from "./calendar";
import type { Money } from "./money";
import { convertQuantity, createQuantity, type Conversion, type Quantity, type QuantityError, type Unit } from "./quantity";
import { err, ok, type Result } from "./result";

/**
 * REAL stock only: what was bought, eaten, corrected or thrown away. Never a plan, never a projection.
 * The stock of a food is a fold over its movements; nothing is stored as a mutable number.
 */
export type MovementKind = "purchase" | "consumption" | "correction-add" | "correction-remove" | "waste";

/**
 * `recordedAt`: when the movement was recorded (epoch ms, a non-negative integer), supplied by the caller and
 * never read from a clock by the domain. It orders movements inside one day (see `compareMovements`); movements
 * recorded before the field existed simply lack it.
 */
type MovementBase = Readonly<{ id: string; foodId: string; day: IsoDate; recordedAt?: number }>;

export type StockMovement =
  | (MovementBase &
      Readonly<{
        kind: MovementKind;
        quantity: Quantity;
        paid?: Money;
        /** Best-before / use-by day of what an addition (purchase, correction-add) brought home: one lot (see `expiry.ts`). Ignored on removals. */
        expiresOn?: IsoDate;
      }>)
  /** Cancels the movement `reverses` (undo). A reversal is never reversed itself. */
  | (MovementBase & Readonly<{ kind: "reversal"; reverses: string }>);

/**
 * How a food is counted: one base unit, and the declared conversions between dimensions (1 pack = 6 piece, or for eggs
 * counted in grams: 1 piece = 60 g and 1 pack = 360 g). A movement uses the first conversion that fits its unit.
 */
export type FoodStockSpec = Readonly<{ foodId: string; baseUnit: Unit; conversions?: readonly Conversion[] }>;

/** A quantity in the base unit of the spec, through the first declared conversion that fits. */
export function convertForSpec(quantity: Quantity, spec: FoodStockSpec): Result<Quantity, QuantityError> {
  const options = spec.conversions ?? [];
  if (options.length === 0) return convertQuantity(quantity, spec.baseUnit);
  let last: Result<Quantity, QuantityError> = convertQuantity(quantity, spec.baseUnit);
  for (const conversion of options) {
    const attempt = convertQuantity(quantity, spec.baseUnit, conversion);
    if (attempt.ok) return attempt;
    last = attempt;
  }
  return last;
}

export type LedgerError =
  | "duplicate-id"
  | "unknown-reversal"
  | "reversal-of-reversal"
  | "already-reversed"
  | "empty-movement";

export type StockLevel = Readonly<{
  /** What is physically at home. Never negative. */
  available: Quantity;
  /** Eaten or discarded beyond what the ledger says was at home: a missing purchase, to be shown, never hidden. */
  unaccounted: Quantity;
}>;

/** Strict check, for authoring: refuses an undo of something already undone. A projection tolerates that (see `stockLevel`). */
export function validateLedger(movements: readonly StockMovement[]): Result<true, LedgerError> {
  return checkLedger(movements, false);
}

function checkLedger(movements: readonly StockMovement[], tolerateRepeatedUndo: boolean): Result<true, LedgerError> {
  const byId = new Map<string, StockMovement>();
  for (const m of movements) {
    if (byId.has(m.id)) return err("duplicate-id");
    byId.set(m.id, m);
    if (m.kind !== "reversal" && m.quantity.amount <= 0) return err("empty-movement");
  }
  const reversed = new Set<string>();
  for (const m of movements) {
    if (m.kind !== "reversal") continue;
    const target = byId.get(m.reverses);
    if (target === undefined) return err("unknown-reversal");
    if (target.kind === "reversal") return err("reversal-of-reversal");
    if (reversed.has(target.id) && !tolerateRepeatedUndo) return err("already-reversed");
    reversed.add(target.id);
  }
  return ok(true);
}

/**
 * Two amounts closer than this, relative to the larger, are the same amount (audit B1): floating point leaves
 * residues such as 0.1 + 0.2 − 0.3 = 5.6·10⁻¹⁷ that are no food at all. One part in a billion is far below what
 * any kitchen scale or label states, and far above the double rounding error (~10⁻¹⁶).
 */
export const SAME_AMOUNT_TOLERANCE = 1e-9;

/**
 * Take `need` from `have`: how much is taken and how much is left. When the two are the same amount within
 * `SAME_AMOUNT_TOLERANCE`, everything is taken and nothing is left or missing, so no phantom residue or shortfall
 * appears. Shared by the stock (`stockLevel`) and the projection (`projectFood`).
 */
export function takeAmount(have: number, need: number): Readonly<{ taken: number; left: number }> {
  const larger = have > need ? have : need;
  const gap = have > need ? have - need : need - have;
  if (gap <= SAME_AMOUNT_TOLERANCE * larger) return { taken: need, left: 0 };
  return need < have ? { taken: need, left: have - need } : { taken: have, left: 0 };
}

/** A movement that is not an undo. */
export type PlainMovement = Exclude<StockMovement, { kind: "reversal" }>;

/**
 * The movements that still stand: not an undo, and not undone by one, whatever day the undo was recorded.
 * For reports over a period (spending), where an undone purchase never happened. Like the stock, it tolerates a
 * repeated undo; an undo of something unknown or of another undo is an error. Input order is kept.
 */
export function activeMovements(movements: readonly StockMovement[]): Result<readonly PlainMovement[], LedgerError> {
  const valid = checkLedger(movements, true);
  if (!valid.ok) return valid;
  const undone = new Set<string>();
  for (const m of movements) if (m.kind === "reversal") undone.add(m.reverses);
  const standing: PlainMovement[] = [];
  for (const m of movements) if (m.kind !== "reversal" && !undone.has(m.id)) standing.push(m);
  return ok(standing);
}

export const isAddition = (m: PlainMovement): boolean => m.kind === "purchase" || m.kind === "correction-add";

/**
 * The order in which movements are applied (audit M5): a total order that never depends on the input order.
 *  1. by day;
 *  2. inside a day, by `recordedAt`; a movement without it (recorded before the field existed) comes before
 *     every movement that has it;
 *  3. at equal `recordedAt` (or both without it), additions (purchase, correction-add) before removals, so a
 *     purchase and a meal of the same day never report food eaten before it was bought;
 *  4. then by id (ids are unique in a ledger).
 * So the last count of the day wins when the caller records `recordedAt`, and old data keeps a fixed order.
 */
function compareMovements(a: PlainMovement, b: PlainMovement): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  if (a.recordedAt !== b.recordedAt) {
    if (a.recordedAt === undefined) return -1;
    if (b.recordedAt === undefined) return 1;
    return a.recordedAt - b.recordedAt;
  }
  if (isAddition(a) !== isAddition(b)) return isAddition(a) ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Day of the earliest undo of each movement. A repeated undo (data merged from several devices) is tolerated. */
function reversalDays(movements: readonly StockMovement[]): Map<string, IsoDate> {
  const reversedFrom = new Map<string, IsoDate>();
  for (const m of movements) {
    if (m.kind !== "reversal") continue;
    const earlier = reversedFrom.get(m.reverses);
    if (earlier === undefined || m.day < earlier) reversedFrom.set(m.reverses, m.day);
  }
  return reversedFrom;
}

/** The movements of one food that count as of `asOf` (not undone by then), in the ledger's total order. Shared by the stock and the lots. */
export function effectiveEntries(entries: readonly PlainMovement[], reversedFrom: ReadonlyMap<string, IsoDate>, asOf: IsoDate | undefined): PlainMovement[] {
  return entries
    .filter((m) => asOf === undefined || m.day <= asOf)
    .filter((m) => {
      const undone = reversedFrom.get(m.id);
      return undone === undefined || (asOf !== undefined && undone > asOf);
    })
    .sort(compareMovements);
}

/** The fold over the movements of one food, already picked from the ledger (in any order: `compareMovements` sorts). */
function foldStock(
  entries: readonly PlainMovement[],
  reversedFrom: ReadonlyMap<string, IsoDate>,
  spec: FoodStockSpec,
  asOf: IsoDate | undefined,
): Result<StockLevel, LedgerError | QuantityError> {
  const effective = effectiveEntries(entries, reversedFrom, asOf);

  let available = 0;
  let unaccounted = 0;
  for (const m of effective) {
    const q = convertForSpec(m.quantity, spec);
    if (!q.ok) return q;
    if (isAddition(m)) {
      available += q.value.amount;
    } else {
      const { taken, left } = takeAmount(available, q.value.amount);
      available = left;
      unaccounted += q.value.amount - taken;
    }
  }
  const a = createQuantity(available, spec.baseUnit);
  if (!a.ok) return a;
  const u = createQuantity(unaccounted, spec.baseUnit);
  if (!u.ok) return u;
  return ok({ available: a.value, unaccounted: u.value });
}

/** Stock of one food as of the end of `asOf` (all movements when omitted). Reversals only count from their own day. */
export function stockLevel(
  movements: readonly StockMovement[],
  spec: FoodStockSpec,
  asOf?: IsoDate,
): Result<StockLevel, LedgerError | QuantityError> {
  // Data merged from several devices can hold two undos of the same movement: the stock must still be computable, so a
  // repeated undo is tolerated here and the earliest one counts.
  const valid = checkLedger(movements, true);
  if (!valid.ok) return valid;
  const entries: PlainMovement[] = [];
  for (const m of movements) if (m.kind !== "reversal" && m.foodId === spec.foodId) entries.push(m);
  return foldStock(entries, reversalDays(movements), spec, asOf);
}

/**
 * The ledger checked once and split by food, so that the stock of many foods costs one pass over the movements plus
 * one fold per food, instead of one pass per food. Internal: `stockLevel` stays the public entry point.
 */
export type LedgerIndex = Readonly<{
  reversedFrom: ReadonlyMap<string, IsoDate>;
  byFood: ReadonlyMap<string, readonly PlainMovement[]>;
}>;

export function indexLedger(movements: readonly StockMovement[]): Result<LedgerIndex, LedgerError> {
  const valid = checkLedger(movements, true);
  if (!valid.ok) return valid;
  const byFood = new Map<string, PlainMovement[]>();
  for (const m of movements) {
    if (m.kind === "reversal") continue;
    const list = byFood.get(m.foodId);
    if (list === undefined) byFood.set(m.foodId, [m]);
    else list.push(m);
  }
  return ok({ reversedFrom: reversalDays(movements), byFood });
}

/** Same result as `stockLevel` over the movements the index was built from. */
export function stockLevelIndexed(
  index: LedgerIndex,
  spec: FoodStockSpec,
  asOf?: IsoDate,
): Result<StockLevel, LedgerError | QuantityError> {
  return foldStock(index.byFood.get(spec.foodId) ?? [], index.reversedFrom, spec, asOf);
}

/** The movement that records eating something for real. It is the only way a plan entry becomes consumption. */
export function consumptionMovement(id: string, foodId: string, day: IsoDate, quantity: Quantity): StockMovement {
  return { id, foodId, day, kind: "consumption", quantity };
}

export function reversalMovement(id: string, foodId: string, day: IsoDate, reverses: string): StockMovement {
  return { id, foodId, day, kind: "reversal", reverses };
}
