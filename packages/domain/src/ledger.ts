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

/** How a food is counted: one base unit, and optionally the declared conversion between dimensions (1 pack = 6 piece). */
export type FoodStockSpec = Readonly<{ foodId: string; baseUnit: Unit; conversion?: Conversion }>;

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

export function validateLedger(movements: readonly StockMovement[]): Result<true, LedgerError> {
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
    if (reversed.has(target.id)) return err("already-reversed");
    reversed.add(target.id);
  }
  return ok(true);
}

/** Stock of one food as of the end of `asOf` (all movements when omitted). Reversals only count from their own day. */
export function stockLevel(
  movements: readonly StockMovement[],
  spec: FoodStockSpec,
  asOf?: IsoDate,
): Result<StockLevel, LedgerError | QuantityError> {
  const valid = validateLedger(movements);
  if (!valid.ok) return valid;

  const reversedFrom = new Map<string, IsoDate>();
  for (const m of movements) if (m.kind === "reversal") reversedFrom.set(m.reverses, m.day);

  const effective = movements
    .map((m, index) => ({ m, index }))
    .filter(({ m }) => m.kind !== "reversal" && m.foodId === spec.foodId && (asOf === undefined || m.day <= asOf))
    .filter(({ m }) => {
      const undone = reversedFrom.get(m.id);
      return undone === undefined || (asOf !== undefined && undone > asOf);
    })
    .sort((a, b) => (a.m.day < b.m.day ? -1 : a.m.day > b.m.day ? 1 : a.index - b.index));

  let available = 0;
  let unaccounted = 0;
  for (const { m } of effective) {
    if (m.kind === "reversal") continue;
    const q = convertQuantity(m.quantity, spec.baseUnit, spec.conversion);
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

/** The movement that records eating something for real. It is the only way a plan entry becomes consumption. */
export function consumptionMovement(id: string, foodId: string, day: IsoDate, quantity: Quantity): StockMovement {
  return { id, foodId, day, kind: "consumption", quantity };
}

export function reversalMovement(id: string, foodId: string, day: IsoDate, reverses: string): StockMovement {
  return { id, foodId, day, kind: "reversal", reverses };
}
