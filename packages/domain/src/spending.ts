import { addDays, daysBetween, isIsoDate, mondayOf, type IsoDate } from "./calendar";
import { amountInBasis, type Food } from "./food";
import { activeMovements, type LedgerError, type StockMovement } from "./ledger";
import type { WeekTotals } from "./mealplan";
import { addMoney, compareMoney, createMoney, createPrice, type Money, type MoneyError, type Price, type PriceError } from "./money";
import { createQuantity, type QuantityError } from "./quantity";
import { err, ok, type Result } from "./result";
import type { ExtraItem } from "./shopping";

/**
 * Costs and prices as they were really paid. Everything here is a pure view over the ledger (purchases with `paid`):
 * it reads, it never writes, and a price it derives is `observed`, never the athlete's own typing and never confirmed
 * on its own. Money is whole cents; an amount that is not known is `null`, never 0.
 */

export type SpendError =
  | MoneyError
  | PriceError
  | QuantityError
  | LedgerError
  | "unknown-food"
  | "invalid-period"
  | "invalid-group"
  | "invalid-window"
  | "invalid-date"
  | "period-mismatch";

// ---------------------------------------------------------------------------------------------
// Observed prices
// ---------------------------------------------------------------------------------------------

/**
 * One observed price: what was paid for the quantity bought, in the food's basis unit (400 g for 1.99 EUR is the price
 * "1.99 EUR per 400 g", kept exact; the per-kg figure is a division for display). The price is `observed` and unconfirmed.
 */
export type ObservedPrice = Readonly<{ movementId: string; day: IsoDate; price: Price }>;

/** All the observed prices of one food, newest first (day, then movement id, both descending). */
export type FoodPriceHistory = Readonly<{ foodId: string; observations: readonly ObservedPrice[] }>;

/** Same food, same ordering rule: the newest purchase first. A total order, so the input order never matters. */
function newestFirst(a: ObservedPrice, b: ObservedPrice): number {
  if (a.day !== b.day) return a.day < b.day ? 1 : -1;
  return a.movementId < b.movementId ? 1 : a.movementId > b.movementId ? -1 : 0;
}

/**
 * Observed prices per food, from purchases that carry `paid`. A purchase undone by a reversal never happened and does
 * not count. A purchase without `paid` is skipped (its price is unknown, not zero), and so is one paid 0 (a gift or a
 * free sample is not a market price; it still counts as a zero in `spendBy`). Two currencies for the same food are an
 * error, never mixed. Sorted by food id.
 */
export function observedPrices(
  movements: readonly StockMovement[],
  foods: ReadonlyMap<string, Food>,
): Result<readonly FoodPriceHistory[], SpendError> {
  const active = activeMovements(movements);
  if (!active.ok) return active;
  const byFood = new Map<string, ObservedPrice[]>();
  for (const m of active.value) {
    if (m.kind !== "purchase" || m.paid === undefined || m.paid.minor <= 0) continue;
    const food = foods.get(m.foodId);
    if (food === undefined) return err("unknown-food");
    const amount = amountInBasis(food, m.quantity);
    if (!amount.ok) return err(amount.error === "conversion-required" ? "conversion-required" : "out-of-range");
    const per = createQuantity(amount.value, food.basis);
    if (!per.ok) return per;
    const price = createPrice(m.paid, per.value, "observed", m.day, false);
    if (!price.ok) return price;
    const list = byFood.get(m.foodId) ?? [];
    const first = list[0];
    if (first !== undefined && first.price.money.currency !== m.paid.currency) return err("currency-mismatch");
    list.push({ movementId: m.id, day: m.day, price: price.value });
    byFood.set(m.foodId, list);
  }
  const histories: FoodPriceHistory[] = [];
  for (const [foodId, list] of byFood) histories.push({ foodId, observations: [...list].sort(newestFirst) });
  histories.sort((a, b) => (a.foodId < b.foodId ? -1 : a.foodId > b.foodId ? 1 : 0));
  return ok(histories);
}

/** Most purchases the median may look at. */
export const MAX_MEDIAN_WINDOW = 50;

/**
 * Two declared views of "the price of this food", never one chosen silently:
 *  - `last`: the most recent observed purchase. Sinew proposes this one: it is what the shop asks today, and it follows
 *    a real change in price at once. Its weakness is that a single odd purchase (an offer, a mistyped total) becomes
 *    "the price" until the next purchase.
 *  - `median`: the median of the last `medianOver` purchases (the old Engine's rule, with 5). It ignores one odd purchase,
 *    but it lags behind a real change: with 1, 2 and 5 EUR/kg the last is 5 and the median is 2 (docs/DIFFERENTIAL.md, D-07).
 * The median is always one real purchase, never an average, so it keeps its day and its exact `Money`: with an even number
 * of purchases it is the lower of the two middle ones. Purchases are ranked by price per unit of the food's basis.
 * Both are `observed` and unconfirmed: the athlete decides whether either becomes his price.
 */
export type PriceViews = Readonly<{
  last: ObservedPrice | null;
  median: ObservedPrice | null;
  /** How many purchases the median looked at (at most `medianOver`). */
  sampleSize: number;
}>;

function unitPrice(p: ObservedPrice): number {
  return p.price.money.minor / p.price.per.amount;
}

export function priceViews(history: FoodPriceHistory, medianOver: number): Result<PriceViews, SpendError> {
  if (!Number.isSafeInteger(medianOver) || medianOver < 1 || medianOver > MAX_MEDIAN_WINDOW) return err("invalid-window");
  const ordered = [...history.observations].sort(newestFirst);
  const sample = ordered.slice(0, medianOver);
  const currency = ordered[0]?.price.money.currency;
  if (ordered.some((o) => o.price.money.currency !== currency)) return err("currency-mismatch");
  if (sample.length === 0) return ok({ last: null, median: null, sampleSize: 0 });
  const ranked = [...sample].sort((a, b) => {
    const d = unitPrice(a) - unitPrice(b);
    return d !== 0 ? (d < 0 ? -1 : 1) : newestFirst(a, b);
  });
  const lowerMiddle = (sample.length - 1 - ((sample.length - 1) % 2)) / 2;
  return ok({ last: sample[0] ?? null, median: ranked[lowerMiddle] ?? null, sampleSize: sample.length });
}

// ---------------------------------------------------------------------------------------------
// Spending over a period
// ---------------------------------------------------------------------------------------------

/** Both days included. */
export type SpendPeriod = Readonly<{ from: IsoDate; to: IsoDate }>;
export const SPEND_GROUPS = ["day", "week", "month", "food", "aisle"] as const;
export type SpendGroupBy = (typeof SPEND_GROUPS)[number];
/** Ten years: a report over more is a mistake, not a question. */
export const MAX_SPEND_PERIOD_DAYS = 3660;

/**
 * `key` is the day, the Monday of the week, `YYYY-MM`, the food id or the aisle. `null` only for the aisle grouping:
 * foods whose aisle is not set.
 */
export type SpendGroup = Readonly<{ key: string | null; spent: Money; purchases: number }>;

export type SpendReport = Readonly<{
  period: SpendPeriod;
  groupBy: SpendGroupBy;
  /** Sum of the priced purchases; `null` when none is priced (not 0). */
  total: Money | null;
  /** Only the groups that have something: a day without purchases is absent, not zero. Time groups ascending; food and aisle by amount, highest first. */
  groups: readonly SpendGroup[];
  /** Purchases in the period with no price paid: counted here, never as 0 inside the total. */
  unpriced: Readonly<{ count: number; foodIds: readonly string[] }>;
}>;

function compareKey(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

/**
 * What was paid in `period`, grouped by day, week (from Monday), month, food or aisle. Only purchases that carry `paid`
 * add up; undone purchases are out; purchases without `paid` are listed apart. Two currencies are an error. The food
 * is looked up only for the aisle grouping (an unknown food is then an error).
 */
export function spendBy(
  movements: readonly StockMovement[],
  foods: ReadonlyMap<string, Food>,
  period: SpendPeriod,
  groupBy: SpendGroupBy,
): Result<SpendReport, SpendError> {
  if (!isIsoDate(period.from) || !isIsoDate(period.to)) return err("invalid-date");
  if (period.to < period.from || daysBetween(period.from, period.to) >= MAX_SPEND_PERIOD_DAYS) return err("invalid-period");
  if (!(SPEND_GROUPS as readonly string[]).includes(groupBy)) return err("invalid-group");
  const active = activeMovements(movements);
  if (!active.ok) return active;

  const groups = new Map<string | null, { spent: Money; purchases: number }>();
  const unpricedFoods = new Set<string>();
  let unpricedCount = 0;
  let total: Money | null = null;

  for (const m of active.value) {
    if (m.kind !== "purchase" || m.day < period.from || m.day > period.to) continue;
    if (m.paid === undefined) {
      unpricedCount += 1;
      unpricedFoods.add(m.foodId);
      continue;
    }
    let key: string | null;
    if (groupBy === "day") key = m.day;
    else if (groupBy === "week") key = mondayOf(m.day);
    else if (groupBy === "month") key = m.day.slice(0, 7);
    else if (groupBy === "food") key = m.foodId;
    else {
      const food = foods.get(m.foodId);
      if (food === undefined) return err("unknown-food");
      key = food.aisle;
    }
    const added: Result<Money, MoneyError> = total === null ? ok(m.paid) : addMoney(total, m.paid);
    if (!added.ok) return added;
    total = added.value;
    const current = groups.get(key);
    const spent = current === undefined ? ok(m.paid) : addMoney(current.spent, m.paid);
    if (!spent.ok) return spent;
    groups.set(key, { spent: spent.value, purchases: (current?.purchases ?? 0) + 1 });
  }

  const list: SpendGroup[] = [];
  for (const [key, g] of groups) list.push({ key, spent: g.spent, purchases: g.purchases });
  const byAmount = groupBy === "food" || groupBy === "aisle";
  list.sort((a, b) => (byAmount && a.spent.minor !== b.spent.minor ? b.spent.minor - a.spent.minor : compareKey(a.key, b.key)));
  return ok({
    period: { from: period.from, to: period.to },
    groupBy,
    total,
    groups: list,
    unpriced: { count: unpricedCount, foodIds: [...unpricedFoods].sort() },
  });
}

/** One purchase of an extra (not a food) as the spending needs it: when, what was paid, and where the amount came from. */
export type ExtraSpend = Readonly<{
  extraId: string;
  day: IsoDate;
  paid?: Money;
  /** `typed`: the person wrote what they paid. `expected`: the amount is the extra's declared expected price, an estimate. */
  paidSource?: "typed" | "expected";
}>;

/**
 * The report of foods plus what was paid for extras in the same period. Paid extras add to the total; an extra without an amount counts as
 * unpriced (never as 0). Also how many extra purchases fell in the period and how many of the paid ones used an expected price, so the
 * screen can say that part of the total is an estimate. Two currencies are an error.
 */
export function addExtraSpend(report: SpendReport, extras: readonly ExtraSpend[]): Result<Readonly<{ report: SpendReport; purchases: number; expected: number }>, SpendError> {
  let total = report.total;
  let unpriced = report.unpriced.count;
  let purchases = 0;
  let expected = 0;
  for (const buy of extras) {
    if (!isIsoDate(buy.day)) return err("invalid-date");
    if (buy.day < report.period.from || buy.day > report.period.to) continue;
    purchases += 1;
    if (buy.paid === undefined) {
      unpriced += 1;
      continue;
    }
    if (buy.paidSource === "expected") expected += 1;
    const added: Result<Money, MoneyError> = total === null ? ok(buy.paid) : addMoney(total, buy.paid);
    if (!added.ok) return added;
    total = added.value;
  }
  return ok({ report: { ...report, total, unpriced: { count: unpriced, foodIds: report.unpriced.foodIds } }, purchases, expected });
}

// ---------------------------------------------------------------------------------------------
// Plan against what was spent
// ---------------------------------------------------------------------------------------------

export type PlanVsSpend = Readonly<{
  /** Monday of the week. */
  week: IsoDate;
  /** Planned cost of the priced parts of the week; `null` when the plan has no prices at all. */
  planned: Money | null;
  /** Paid in the week; `null` when nothing is priced and something was bought without a price. */
  spent: Money | null;
  /** Spent against planned: `over` when more was paid than planned. `null` when either side is unknown. */
  difference: Readonly<{ direction: "over" | "under" | "even"; amount: Money }> | null;
  /** True when either side is a lower bound: some planned food has no price, or some purchase was paid without a price. */
  partial: boolean;
  plannedPartial: boolean;
  unpricedPurchases: number;
}>;

/**
 * The planned cost of a week (`weekTotals`) against what was really paid in the same seven days. `spend` must be a
 * report for exactly that week (Monday to Sunday); any grouping will do, only its total is read. A week with no
 * purchase at all is a real 0 spent, a week with only unpriced purchases is unknown. Whole cents, no floating point.
 */
export function planCostVsSpend(plan: WeekTotals, spend: SpendReport): Result<PlanVsSpend, SpendError> {
  const first = plan.days[0];
  const last = plan.days[plan.days.length - 1];
  if (plan.days.length !== 7 || first === undefined || last === undefined) return err("invalid-period");
  if (spend.period.from !== first.day || spend.period.to !== last.day) return err("period-mismatch");

  const planned = plan.total.cost?.money ?? null;
  let spent: Money | null = spend.total;
  if (spent === null && spend.unpriced.count === 0 && planned !== null) {
    const zero = createMoney(0, planned.currency);
    if (!zero.ok) return zero;
    spent = zero.value;
  }

  let difference: PlanVsSpend["difference"] = null;
  if (planned !== null && spent !== null) {
    const order = compareMoney(spent, planned);
    if (!order.ok) return order;
    const gap = order.value === 0 ? 0 : order.value > 0 ? spent.minor - planned.minor : planned.minor - spent.minor;
    const amount = createMoney(gap, planned.currency);
    if (!amount.ok) return amount;
    difference = { direction: order.value === 0 ? "even" : order.value > 0 ? "over" : "under", amount: amount.value };
  }
  return ok({
    week: first.day,
    planned,
    spent,
    difference,
    partial: plan.total.partialCost || spend.unpriced.count > 0,
    plannedPartial: plan.total.partialCost,
    unpricedPurchases: spend.unpriced.count,
  });
}

// ---------------------------------------------------------------------------------------------
// Recurring extras
// ---------------------------------------------------------------------------------------------

export type RecurringExtra = Readonly<{
  extra: ExtraItem;
  lastBought: IsoDate | null;
  /** Last purchase plus the declared interval; `null` when it was never bought (due now, as `dueExtras` says). */
  nextDue: IsoDate | null;
}>;

/**
 * The extras that repeat (a declared whole number of days), with the day each is expected next: the last purchase plus
 * the interval the athlete declared. It is an estimate from that declaration only, not learned from habits. It agrees
 * with `dueExtras` by construction: an extra is due on day D exactly when `nextDue` is `null` or at most D.
 * Extras without a valid interval are not listed. Never-bought first, then by day, then by id.
 */
export function recurringExtras(
  extras: readonly ExtraItem[],
  purchaseDays: ReadonlyMap<string, readonly IsoDate[]>,
): Result<readonly RecurringExtra[], SpendError> {
  const rows: RecurringExtra[] = [];
  for (const extra of extras) {
    const every = extra.repeatEveryDays;
    if (every === undefined || !Number.isSafeInteger(every) || every < 1) continue;
    let lastBought: IsoDate | null = null;
    for (const d of purchaseDays.get(extra.id) ?? []) {
      if (!isIsoDate(d)) return err("invalid-date");
      if (lastBought === null || d > lastBought) lastBought = d;
    }
    rows.push({ extra, lastBought, nextDue: lastBought === null ? null : addDays(lastBought, every) });
  }
  rows.sort((a, b) => {
    if (a.nextDue !== b.nextDue) return a.nextDue === null ? -1 : b.nextDue === null ? 1 : a.nextDue < b.nextDue ? -1 : 1;
    return a.extra.id < b.extra.id ? -1 : a.extra.id > b.extra.id ? 1 : 0;
  });
  return ok(rows);
}
