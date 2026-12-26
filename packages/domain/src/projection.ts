import type { IsoDate } from "./calendar";
import { convertForSpec, indexLedger, takeAmount, stockLevel, stockLevelIndexed, type FoodStockSpec, type LedgerError, type LedgerIndex, type StockLevel, type StockMovement } from "./ledger";
import { createQuantity, type Quantity, type QuantityError } from "./quantity";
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
  return projectFromLevel(spec, level.value, plan, today, until);
}

/** The day-by-day walk, from the stock already known; `plan` may hold other foods or days, they are skipped. */
function projectFromLevel(
  spec: FoodStockSpec,
  level: StockLevel,
  plan: readonly PlannedConsumption[],
  today: IsoDate,
  until: IsoDate,
): Result<FoodProjection, ProjectionError> {
  const perDay = new Map<IsoDate, number>();
  for (const entry of plan) {
    if (entry.foodId !== spec.foodId || entry.fulfilledBy !== undefined) continue;
    if (entry.day < today || entry.day > until) continue;
    const q = convertForSpec(entry.quantity, spec);
    if (!q.ok) return q;
    perDay.set(entry.day, (perDay.get(entry.day) ?? 0) + q.value.amount);
  }

  let stock = level.available.amount;
  let plannedTotal = 0;
  let coveredTotal = 0;
  let firstShortfall: IsoDate | null = null;
  const days: DayProjection[] = [];
  // Only the days that have something planned matter, in calendar order (ISO dates sort as text).
  for (const day of [...perDay.keys()].sort()) {
    const planned = perDay.get(day) ?? 0;
    const { taken: covered, left } = takeAmount(stock, planned);
    const toBuy = planned - covered;
    stock = left;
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
  return ok({ foodId: spec.foodId, startStock: level.available, days, planned: p, covered: c, toBuy: b, firstShortfall });
}

/**
 * One projection per spec, in the order given, from a ledger already checked and split by food (`indexLedger`).
 * The plan is split by food once too, so a window over thousands of foods reads every movement and every planned entry
 * once, not once per food. Same results and same first error as `projectFood` called food by food.
 */
export function projectEach(
  specs: readonly FoodStockSpec[],
  ledger: LedgerIndex,
  plan: readonly PlannedConsumption[],
  today: IsoDate,
  until: IsoDate,
): Result<readonly FoodProjection[], ProjectionError> {
  if (until < today) return err("invalid-window");
  const byFood = splitPlan(plan, today, until);
  const out: FoodProjection[] = [];
  for (const spec of specs) {
    const projection = projectIndexed(spec, ledger, byFood, today, until);
    if (!projection.ok) return projection;
    out.push(projection.value);
  }
  return ok(out);
}

/** The entries of the window that count (not yet fulfilled, from `today` to `until`), grouped by food: split once, read by every food. */
export function splitPlan(plan: readonly PlannedConsumption[], today: IsoDate, until: IsoDate): ReadonlyMap<string, readonly PlannedConsumption[]> {
  const byFood = new Map<string, PlannedConsumption[]>();
  for (const entry of plan) {
    if (entry.fulfilledBy !== undefined || entry.day < today || entry.day > until) continue;
    const list = byFood.get(entry.foodId);
    if (list === undefined) byFood.set(entry.foodId, [entry]);
    else list.push(entry);
  }
  return byFood;
}

/**
 * The projection of ONE food from a ledger already checked (`indexLedger`) and a plan already split (`splitPlan`): the cost of a food is its own
 * movements and entries, so a screen that goes over thousands of foods and keeps each food's own error (the pantry) reads the ledger once.
 * `until` must not be before `today` (`projectEach` and `projectFood` check it).
 */
export function projectIndexed(
  spec: FoodStockSpec,
  ledger: LedgerIndex,
  byFood: ReadonlyMap<string, readonly PlannedConsumption[]>,
  today: IsoDate,
  until: IsoDate,
): Result<FoodProjection, ProjectionError> {
  const level = stockLevelIndexed(ledger, spec, today);
  if (!level.ok) return level;
  return projectFromLevel(spec, level.value, byFood.get(spec.foodId) ?? [], today, until);
}

/** The shopping list for a window: one projection per food that is planned, sorted by food id. */
export function shoppingNeeds(
  specs: readonly FoodStockSpec[],
  movements: readonly StockMovement[],
  plan: readonly PlannedConsumption[],
  today: IsoDate,
  until: IsoDate,
): Result<readonly FoodProjection[], ProjectionError> {
  const sorted = [...specs].sort((a, b) => (a.foodId < b.foodId ? -1 : a.foodId > b.foodId ? 1 : 0));
  if (sorted.length === 0) return ok([]);
  if (until < today) return err("invalid-window");
  const ledger = indexLedger(movements);
  if (!ledger.ok) return ledger;
  const all = projectEach(sorted, ledger.value, plan, today, until);
  if (!all.ok) return all;
  return ok(all.value.filter((projection) => projection.days.length > 0));
}
