import type { ExtraPurchase } from "@sinew/data";
import {
  addExtraSpend,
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

/** One purchase of an extra in the period, with its name (`null` when the extra was deleted: it still cost money). */
export interface ExtraRow {
  readonly purchase: ExtraPurchase;
  readonly name: string | null;
}

export interface SpendingView {
  readonly period: SpendPeriod;
  /** Foods and extras together: the total, and what has no price (food purchases and extras without an amount). */
  readonly report: SpendReport;
  /** Only the food purchases: what the plan is compared with, and the list of foods without a price. */
  readonly foodReport: SpendReport;
  /** The extras bought in the period, newest first. */
  readonly extraRows: readonly ExtraRow[];
  /** Of the paid ones, how many are at the extra's expected price (an estimate). */
  readonly extrasExpected: number;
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

function purchaseDays(purchases: readonly ExtraPurchase[]): ReadonlyMap<string, readonly IsoDate[]> {
  const days = new Map<string, IsoDate[]>();
  for (const p of purchases) days.set(p.extraId, [...(days.get(p.extraId) ?? []), p.day]);
  return days;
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
  const foodReport = spendBy(movements, foods, period, "food");
  if (!foodReport.ok) return foodReport.error;
  const extraPurchases = data.extraPurchases ?? [];
  const joined = addExtraSpend(foodReport.value, extraPurchases);
  if (!joined.ok) return joined.error;
  const report = joined.value.report;
  const names = new Map(data.extras.map((e) => [e.id, e.name]));
  const extraRows = extraPurchases
    .filter((p) => p.day >= period.from && p.day <= period.to)
    .sort((a, b) => (a.day === b.day ? (a.id < b.id ? -1 : 1) : a.day < b.day ? 1 : -1))
    .map((purchase): ExtraRow => ({ purchase, name: names.get(purchase.extraId) ?? null }));
  const rows = foodReport.value.groups.map((g): GroupRow => {
    const food = foods.get(g.key ?? "") ?? null;
    return { key: g.key ?? "none", food, aisle: food?.aisle ?? null, spent: g.spent, purchases: g.purchases };
  });

  const trend = Array.from({ length: TREND }, (_, i) => {
    const past = shiftPeriod(every, period, i + 1 - TREND);
    const r = spendBy(movements, foods, past, "food");
    const withExtras = r.ok ? addExtraSpend(r.value, extraPurchases) : r;
    const all = withExtras.ok ? withExtras.value.report : null;
    return { from: past.from, total: all === null ? null : all.total !== null ? all.total.minor : all.unpriced.count > 0 ? null : 0 };
  });

  const state = budget !== null && budget.every === every ? budgetState(budget, report, today) : null;
  let plan: PlanVsSpend | null = null;
  if (every === "week") {
    const week = weekTotals(data.plan, period.from, foods, new Map(data.recipes.map((r) => [r.id, r])), prices);
    const compared = week.ok ? planCostVsSpend(week.value, foodReport.value) : null;
    if (compared !== null && compared.ok) plan = compared.value;
  }
  const zero = createMoney(0, CURRENCY);
  const spent = report.total ?? (report.unpriced.count === 0 && zero.ok ? zero.value : null);
  const recurring = recurringExtras(data.extras, purchaseDays(data.extraPurchases ?? []));
  return { period, report: report, foodReport: foodReport.value, extraRows, extrasExpected: joined.value.expected, spent, budget: state !== null && state.ok ? state.value : null, foods: rows, aisles: byAisle(rows), trend, plan, recurring: recurring.ok ? recurring.value : [] };
}
