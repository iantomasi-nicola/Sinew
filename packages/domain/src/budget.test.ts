import { describe, expect, it } from "vitest";
import { budgetPeriodOf, budgetState, createMoney, createSpendBudget, shiftPeriod, type IsoDate, type Money, type SpendBudget, type SpendReport } from "./index";

const d = (s: string) => s as IsoDate;
const eur = (minor: number): Money => {
  const m = createMoney(minor, "EUR");
  if (!m.ok) throw new Error(m.error);
  return m.value;
};
const budget = (every: "week" | "month", minor: number): SpendBudget => {
  const b = createSpendBudget(every, eur(minor));
  if (!b.ok) throw new Error(b.error);
  return b.value;
};
const report = (from: string, to: string, total: number | null, unpriced = 0): SpendReport => ({
  period: { from: d(from), to: d(to) }, groupBy: "day", total: total === null ? null : eur(total), groups: [], unpriced: { count: unpriced, foodIds: [] },
});

describe("budget periods", () => {
  it("a week runs Monday to Sunday, a month from the 1st to its last day (leap February and December included)", () => {
    expect(budgetPeriodOf("week", d("2026-12-24"))).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(budgetPeriodOf("month", d("2028-02-10"))).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(budgetPeriodOf("month", d("2026-12-24"))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(budgetPeriodOf("month", d("2026-09-30"))).toEqual({ from: "2026-09-01", to: "2026-09-30" });
  });
  it("moves by whole periods across a year", () => {
    expect(shiftPeriod("month", budgetPeriodOf("month", d("2026-12-05")), 1)).toEqual({ from: "2027-01-01", to: "2027-01-31" });
    expect(shiftPeriod("month", budgetPeriodOf("month", d("2027-01-05")), -2)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(shiftPeriod("week", budgetPeriodOf("week", d("2027-01-01")), -1)).toEqual({ from: "2026-12-21", to: "2026-12-27" });
  });
});

describe("budget state", () => {
  it("says what is left, the ratio and the days, today included", () => {
    const s = budgetState(budget("week", 8000), report("2026-12-21", "2026-12-27", 6000), d("2026-12-24"));
    expect(s).toEqual({ ok: true, value: { budget: budget("week", 8000), spent: eur(6000), balance: { direction: "under", amount: eur(2000) }, ratio: 0.75, daysLeft: 4, partial: false } });
  });
  it("says the excess, and no days once the period is over", () => {
    const s = budgetState(budget("month", 10000), report("2026-11-01", "2026-11-30", 12500), d("2026-12-24"));
    expect(s.ok && s.value).toMatchObject({ balance: { direction: "over", amount: { minor: 2500 } }, ratio: 1.25, daysLeft: 0 });
  });
  it("nothing bought is a real zero; bought without a price is unknown, never zero", () => {
    const none = budgetState(budget("week", 8000), report("2026-12-21", "2026-12-27", null), d("2026-12-21"));
    expect(none.ok && none.value).toMatchObject({ spent: { minor: 0 }, daysLeft: 7, partial: false });
    const unknown = budgetState(budget("week", 8000), report("2026-12-21", "2026-12-27", null, 2), d("2026-12-21"));
    expect(unknown.ok && unknown.value).toMatchObject({ spent: null, balance: null, ratio: null, partial: true });
  });
  it("refuses a zero budget and a report of another period", () => {
    expect(createSpendBudget("week", eur(0))).toEqual({ ok: false, error: "invalid-budget" });
    expect(budgetState(budget("month", 1), report("2026-12-21", "2026-12-27", 1), d("2026-12-24"))).toEqual({ ok: false, error: "period-mismatch" });
  });
});
