import { addDays, daysBetween, type IsoDate } from "./calendar";
import { stockLevel, type FoodStockSpec, type LedgerError, type StockMovement } from "./ledger";
import { convertQuantity, createQuantity, type Quantity, type QuantityError } from "./quantity";
import { err, ok, type Result } from "./result";

/** PLANNED consumption. It never touches the stock: it only reserves it in a projection. */
export type PlannedConsumption = Readonly<{
  id: string;
  foodId: string;
  day: IsoDate;
  quantity: Quantity;
  /** Id of the real consumption movement once eaten: from then on the ledger carries it and the plan stops reserving. */
  fulfilledBy?: string;
}>;

export type DayProjection = Readonly<{
  day: IsoDate;
  planned: Quantity;
  /** Covered by what is at home. */
  covered: Quantity;
  /** To buy: planned minus covered. */
  toBuy: Quantity;
  /** Stock left at home after this day, if the plan is followed. */
  stockAfter: Quantity;
}>;

export type FoodProjection = Readonly<{
  foodId: string;
  startStock: Quantity;
  days: readonly DayProjection[];
  planned: Quantity;
  covered: Quantity;
  toBuy: Quantity;
  /** First day on which the stock does not cover the plan; null when it always does. */
  firstShortfall: IsoDate | null;
}>;

export type ProjectionError = LedgerError | QuantityError | "invalid-window";

/**
 * Day by day from `today` to `until` (both included): each planned entry takes what the stock still has,
 * the rest must be bought. Pure: nothing is written, the inputs are not changed.
 * Invariant (tested): planned = covered + toBuy, and stockAfter = startStock - covered.
 */
export function projectFood(
  spec: FoodStockSpec,
  movements: readonly StockMovement[],
  plan: readonly PlannedConsumption[],
  today: IsoDate,
  until: IsoDate,
): Result<FoodProjection, ProjectionError> {
  if (until < today) return err("invalid-window");
  const level = stockLevel(movements, spec, today);
  if (!level.ok) return level;

  const perDay = new Map<IsoDate, number>();
  for (const entry of plan) {
    if (entry.foodId !== spec.foodId || entry.fulfilledBy !== undefined) continue;
    if (entry.day < today || entry.day > until) continue;
    const q = convertQuantity(entry.quantity, spec.baseUnit, spec.conversion);
    if (!q.ok) return q;
    perDay.set(entry.day, (perDay.get(entry.day) ?? 0) + q.value.amount);
  }

  let stock = level.value.available.amount;
  let plannedTotal = 0;
  let coveredTotal = 0;
  let firstShortfall: IsoDate | null = null;
  const days: DayProjection[] = [];
  const span = daysBetween(today, until);
  for (let i = 0; i <= span; i += 1) {
    const day = addDays(today, i);
    const planned = perDay.get(day);
    if (planned === undefined) continue;
    const covered = planned < stock ? planned : stock;
    const toBuy = planned - covered;
    stock -= covered;
    plannedTotal += planned;
    coveredTotal += covered;
    if (toBuy > 0 && firstShortfall === null) firstShortfall = day;
    const row = [planned, covered, toBuy, stock].map((n) => createQuantity(n, spec.baseUnit));
    for (const r of row) if (!r.ok) return r;
    const [p, c, b, s] = row.map((r) => (r.ok ? r.value : undefined)) as [Quantity, Quantity, Quantity, Quantity];
    days.push({ day, planned: p, covered: c, toBuy: b, stockAfter: s });
  }

  const totals = [plannedTotal, coveredTotal, plannedTotal - coveredTotal].map((n) => createQuantity(n, spec.baseUnit));
  for (const t of totals) if (!t.ok) return t;
  const [p, c, b] = totals.map((t) => (t.ok ? t.value : undefined)) as [Quantity, Quantity, Quantity];
  return ok({ foodId: spec.foodId, startStock: level.value.available, days, planned: p, covered: c, toBuy: b, firstShortfall });
}

/** The shopping list for a window: one projection per food that is planned, sorted by food id. */
export function shoppingNeeds(
  specs: readonly FoodStockSpec[],
  movements: readonly StockMovement[],
  plan: readonly PlannedConsumption[],
  today: IsoDate,
  until: IsoDate,
): Result<readonly FoodProjection[], ProjectionError> {
  const out: FoodProjection[] = [];
  const sorted = [...specs].sort((a, b) => (a.foodId < b.foodId ? -1 : a.foodId > b.foodId ? 1 : 0));
  for (const spec of sorted) {
    const projection = projectFood(spec, movements, plan, today, until);
    if (!projection.ok) return projection;
    if (projection.value.days.length > 0) out.push(projection.value);
  }
  return ok(out);
}
