import type { ExtraPurchase } from "@sinew/data";
import {
  addMoney,
  budgetPeriodOf,
  budgetState,
  createMoney,
  planCostVsSpend,
  recurringExtras,
  shiftPeriod,
  spendBy,
  weekTotals,
  type Aisle,
  type BudgetPeriod,
  type BudgetState,
  type Food,
  type IsoDate,
  type Money,
  type PlanVsSpend,
  type Price,
  type RecurringExtra,
  type SpendBudget,
  type SpendPeriod,
  type SpendReport,
} from "@sinew/domain";
import { CURRENCY, sanitizeLedger, type KitchenData } from "../../pantry/kitchen";

/*
  The model of the Spending screen: a pure view over the ledger (what was really paid), the plan and the budget. It never writes. A food
  that was deleted still cost money: its purchases stay in the total and have no name.
*/

/** How many periods the chart looks back at, the shown one included. */
export const TREND = 6;

export interface GroupRow {
  readonly key: string;
  readonly food: Food | null;
  readonly aisle: Aisle | null;
  readonly spent: Money;
  readonly purchases: number;
}

export interface SpendingView {
  readonly period: SpendPeriod;
  readonly report: SpendReport;
  /** Paid in the period: a real zero when nothing was bought, `null` when things were bought and none has a price. */
  readonly spent: Money | null;
  readonly budget: BudgetState | null;
  readonly foods: readonly GroupRow[];
  readonly aisles: readonly GroupRow[];
  /** Total of each period, oldest first; `null` when it is unknown (bought without prices), a real 0 when nothing was bought. */
  readonly trend: readonly { readonly from: IsoDate; readonly total: number | null }[];
  /** Only for a week. */
  readonly plan: PlanVsSpend | null;
  readonly recurring: readonly RecurringExtra[];
}

function byAisle(rows: readonly GroupRow[]): readonly GroupRow[] {
  const groups = new Map<Aisle | null, GroupRow>();
  for (const row of rows) {
    const held = groups.get(row.aisle);
    const spent = held === undefined ? { ok: true as const, value: row.spent } : addMoney(held.spent, row.spent);
    if (!spent.ok) continue;
    groups.set(row.aisle, { key: row.aisle ?? "none", food: null, aisle: row.aisle, spent: spent.value, purchases: (held?.purchases ?? 0) + row.purchases });
  }
  return [...groups.values()].sort((a, b) => b.spent.minor - a.spent.minor || (a.key < b.key ? -1 : 1));
}

function lastDays(purchases: readonly ExtraPurchase[]): ReadonlyMap<string, readonly IsoDate[]> {
  return new Map(purchases.map((p) => [p.extraId, [p.day]]));
}

export interface SpendingInput {
  readonly data: KitchenData;
  readonly prices: ReadonlyMap<string, Price>;
  readonly today: IsoDate;
  readonly budget: SpendBudget | null;
  readonly every: BudgetPeriod;
  /** Any day of the period to show. */
  readonly day: IsoDate;
}

/** The view, or the reason it cannot be worked out (two currencies in the ledger). */
export function spendingView({ data, prices, today, budget, every, day }: SpendingInput): SpendingView | string {
  const foods = new Map(data.foods.map((f) => [f.id, f]));
  const movements = sanitizeLedger(data.movements).movements;
  const period = budgetPeriodOf(every, day);
  const report = spendBy(movements, foods, period, "food");
  if (!report.ok) return report.error;
  const rows = report.value.groups.map((g): GroupRow => {
    const food = foods.get(g.key ?? "") ?? null;
    return { key: g.key ?? "none", food, aisle: food?.aisle ?? null, spent: g.spent, purchases: g.purchases };
  });

  const trend = Array.from({ length: TREND }, (_, i) => {
    const past = shiftPeriod(every, period, i + 1 - TREND);
    const r = spendBy(movements, foods, past, "food");
    return { from: past.from, total: !r.ok ? null : r.value.total !== null ? r.value.total.minor : r.value.unpriced.count > 0 ? null : 0 };
  });

  const state = budget !== null && budget.every === every ? budgetState(budget, report.value, today) : null;
  let plan: PlanVsSpend | null = null;
  if (every === "week") {
    const week = weekTotals(data.plan, period.from, foods, new Map(data.recipes.map((r) => [r.id, r])), prices);
    const compared = week.ok ? planCostVsSpend(week.value, report.value) : null;
    if (compared !== null && compared.ok) plan = compared.value;
  }
  const zero = createMoney(0, CURRENCY);
  const spent = report.value.total ?? (report.value.unpriced.count === 0 && zero.ok ? zero.value : null);
  const recurring = recurringExtras(data.extras, lastDays(data.extraPurchases ?? []));
  return { period, report: report.value, spent, budget: state !== null && state.ok ? state.value : null, foods: rows, aisles: byAisle(rows), trend, plan, recurring: recurring.ok ? recurring.value : [] };
}
