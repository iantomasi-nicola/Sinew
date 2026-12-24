import { addDays, daysBetween, isIsoDate, mondayOf, type IsoDate } from "./calendar";
import { createMoney, type Money, type MoneyError } from "./money";
import { err, ok, type Result } from "./result";
import type { SpendPeriod, SpendReport } from "./spending";

/**
 * The amount the athlete wants to spend on food in a week or in a month, against what was really paid. Pure view: it reads a
 * `SpendReport` and never writes. What is not known stays `null`: purchases without a price make the spent amount a lower bound.
 */

export const BUDGET_PERIODS = ["week", "month"] as const;
export type BudgetPeriod = (typeof BUDGET_PERIODS)[number];

export type SpendBudget = Readonly<{ every: BudgetPeriod; amount: Money }>;
export type BudgetError = MoneyError | "invalid-budget" | "invalid-date" | "period-mismatch";

export function isBudgetPeriod(value: unknown): value is BudgetPeriod {
  return (BUDGET_PERIODS as readonly unknown[]).includes(value);
}

/** A budget of zero is refused: «no budget» is the absence of the record, not a budget nobody can meet. */
export function createSpendBudget(every: BudgetPeriod, amount: Money): Result<SpendBudget, BudgetError> {
  if (!isBudgetPeriod(every) || !(amount.minor > 0)) return err("invalid-budget");
  return ok(Object.freeze({ every, amount }));
}

/** The first day of the next calendar month. */
function nextMonth(day: IsoDate): IsoDate {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const text = month === 12 ? `${String(year + 1).padStart(4, "0")}-01-01` : `${day.slice(0, 5)}${String(month + 1).padStart(2, "0")}-01`;
  return text as IsoDate;
}

/** The week (Monday to Sunday) or the calendar month that holds `day`, both ends included. */
export function budgetPeriodOf(every: BudgetPeriod, day: IsoDate): SpendPeriod {
  if (every === "week") {
    const from = mondayOf(day);
    return { from, to: addDays(from, 6) };
  }
  return { from: `${day.slice(0, 7)}-01` as IsoDate, to: addDays(nextMonth(day), -1) };
}

/** The same period `steps` before (negative) or after (positive). */
export function shiftPeriod(every: BudgetPeriod, period: SpendPeriod, steps: number): SpendPeriod {
  let current = period;
  for (let i = 0; i < (steps < 0 ? -steps : steps); i += 1) current = budgetPeriodOf(every, steps < 0 ? addDays(current.from, -1) : addDays(current.to, 1));
  return current;
}

export type BudgetState = Readonly<{
  budget: SpendBudget;
  /** Paid in the period; `null` when things were bought but none carries a price. Nothing bought at all is a real 0. */
  spent: Money | null;
  /** What is left (`under`) or the excess (`over`); `null` when `spent` is unknown. */
  balance: Readonly<{ direction: "under" | "over"; amount: Money }> | null;
  /** Spent over budget, not capped; `null` when unknown. */
  ratio: number | null;
  /** Days of the period from `today` on, today included; 0 when it is over. */
  daysLeft: number;
  /** Some purchase has no price: `spent` is a lower bound. */
  partial: boolean;
}>;

/** The budget of the period of `report`, seen from `today`. The report must cover exactly one week or month of the budget. */
export function budgetState(budget: SpendBudget, report: SpendReport, today: IsoDate): Result<BudgetState, BudgetError> {
  if (!isIsoDate(today)) return err("invalid-date");
  const expected = budgetPeriodOf(budget.every, report.period.from);
  if (expected.from !== report.period.from || expected.to !== report.period.to) return err("period-mismatch");
  if (report.total !== null && report.total.currency !== budget.amount.currency) return err("currency-mismatch");
  const left = today > report.period.to ? 0 : daysBetween(today < report.period.from ? report.period.from : today, report.period.to) + 1;
  const partial = report.unpriced.count > 0;
  let spent = report.total;
  if (spent === null && !partial) {
    const zero = createMoney(0, budget.amount.currency);
    if (!zero.ok) return zero;
    spent = zero.value;
  }
  if (spent === null) return ok({ budget, spent, balance: null, ratio: null, daysLeft: left, partial });
  const over = spent.minor > budget.amount.minor;
  const amount = createMoney(over ? spent.minor - budget.amount.minor : budget.amount.minor - spent.minor, budget.amount.currency);
  if (!amount.ok) return amount;
  return ok({ budget, spent, balance: { direction: over ? "over" : "under", amount: amount.value }, ratio: spent.minor / budget.amount.minor, daysLeft: left, partial });
}
