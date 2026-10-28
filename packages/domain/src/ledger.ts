import type { IsoDate } from "./calendar";
import type { Money } from "./money";
import { convertQuantity, createQuantity, type Conversion, type Quantity, type QuantityError, type Unit } from "./quantity";
import { err, ok, type Result } from "./result";

/**
 * REAL stock only: what was bought, eaten, corrected or thrown away. Never a plan, never a projection.
 * The stock of a food is a fold over its movements; nothing is stored as a mutable number.
 */
export type MovementKind = "purchase" | "consumption" | "correction-add" | "correction-remove" | "waste";

type MovementBase = Readonly<{ id: string; foodId: string; day: IsoDate }>;

export type StockMovement =
  | (MovementBase & Readonly<{ kind: MovementKind; quantity: Quantity; paid?: Money }>)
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

/** A movement of one food with its place in the input: ties on the same day keep input order. */
type Entry = Readonly<{ m: PlainMovement; index: number }>;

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

/** The fold over the movements of one food, already picked from the ledger (`entries` in input order). */
function foldStock(
  entries: readonly Entry[],
  reversedFrom: ReadonlyMap<string, IsoDate>,
  spec: FoodStockSpec,
  asOf: IsoDate | undefined,
): Result<StockLevel, LedgerError | QuantityError> {
  const effective = entries
    .filter(({ m }) => asOf === undefined || m.day <= asOf)
    .filter(({ m }) => {
      const undone = reversedFrom.get(m.id);
      return undone === undefined || (asOf !== undefined && undone > asOf);
    })
    .sort((a, b) => (a.m.day < b.m.day ? -1 : a.m.day > b.m.day ? 1 : a.index - b.index));

  let available = 0;
  let unaccounted = 0;
  for (const { m } of effective) {
    const q = convertForSpec(m.quantity, spec);
    if (!q.ok) return q;
    if (m.kind === "purchase" || m.kind === "correction-add") {
      available += q.value.amount;
    } else {
      const taken = q.value.amount < available ? q.value.amount : available;
      available -= taken;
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
  const entries: Entry[] = [];
  movements.forEach((m, index) => {
    if (m.kind !== "reversal" && m.foodId === spec.foodId) entries.push({ m, index });
  });
  return foldStock(entries, reversalDays(movements), spec, asOf);
}

/**
 * The ledger checked once and split by food, so that the stock of many foods costs one pass over the movements plus
 * one fold per food, instead of one pass per food. Internal: `stockLevel` stays the public entry point.
 */
export type LedgerIndex = Readonly<{
  reversedFrom: ReadonlyMap<string, IsoDate>;
  byFood: ReadonlyMap<string, readonly Entry[]>;
}>;

export function indexLedger(movements: readonly StockMovement[]): Result<LedgerIndex, LedgerError> {
  const valid = checkLedger(movements, true);
  if (!valid.ok) return valid;
  const byFood = new Map<string, Entry[]>();
  movements.forEach((m, index) => {
    if (m.kind === "reversal") return;
    const list = byFood.get(m.foodId);
    if (list === undefined) byFood.set(m.foodId, [{ m, index }]);
    else list.push({ m, index });
  });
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
