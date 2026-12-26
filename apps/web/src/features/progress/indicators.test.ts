import { createWeighIn, type DietReport, type IsoDate, type WeighIn } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import type { WeighInRow } from "../checkin/records";
import type { Observed } from "./energy";
import { bodyMassIndex, goalValues, newGoal, startValue, weeklyBalance } from "./indicators";

const d = (s: string): IsoDate => s as IsoDate;

function row(day: string, weightKg: number, bodyFatPercent?: number, hlc = day, extra: Partial<Pick<WeighIn, "source" | "outOfProtocol">> = {}): WeighInRow {
  const made = createWeighIn({ id: `id-${day}-${hlc}`, day: d(day), weightKg, source: "manual", ...extra, ...(bodyFatPercent === undefined ? {} : { bodyFatPercent }) });
  if (!made.ok) throw new Error(made.error);
  return { weighIn: made.value, hlc };
}

const report = (loggedDays: number, perDay: number | null, reliable: boolean): DietReport => ({ loggedDays, averages: { kcal: { perDay, coverage: 1, reliable } } }) as unknown as DietReport;
const observed = (tdee: number): Observed => ({ status: "ok", tdee: { value: tdee } }) as unknown as Observed;

describe("bodyMassIndex", () => {
  it("is weight over height squared: 72 kg at 180 cm is 72 / 3,24 = 22,22", () => {
    expect(bodyMassIndex(72, 180)).toBeCloseTo(22.222, 3);
  });
  it("refuses what is not a size", () => {
    expect(bodyMassIndex(0, 180)).toBeNull();
    expect(bodyMassIndex(72, 0)).toBeNull();
  });
});

describe("weeklyBalance", () => {
  it("is the intake mean minus the observed need: 2350 - 2600 = -250", () => {
    const ok = weeklyBalance(report(5, 2350, true), observed(2600));
    if (ok.status !== "ok") throw new Error(ok.status);
    expect(ok).toMatchObject({ kcalPerDay: -250, tdeeKcal: 2600, loggedDays: 5, totalKcal: -1250 });
    // Only the 5 diary days count: -1250 kcal / 5628.585 kcal per kg (fat fraction 0.5) = -0.2221 kg; the other two days are not assumed.
    expect(ok.equivalentKg.value).toBeCloseTo(-1250 / 5628.585, 6);
    expect(ok.equivalentKg.low).toBeLessThan(ok.equivalentKg.value);
  });
  it("gives no number without the observed need, with too few diary days, or with incomplete foods", () => {
    expect(weeklyBalance(report(6, 2300, true), { status: "insufficient" } as unknown as Observed)).toEqual({ status: "no-tdee" });
    expect(weeklyBalance(report(3, 2300, true), observed(2600))).toEqual({ status: "few-days", loggedDays: 3 });
    expect(weeklyBalance(report(6, 2300, false), observed(2600))).toEqual({ status: "incomplete", loggedDays: 6 });
    expect(weeklyBalance(report(6, null, true), observed(2600))).toEqual({ status: "incomplete", loggedDays: 6 });
  });
});

describe("goals", () => {
  const rows = [row("2026-10-01", 76, 20), row("2026-10-20", 74.5), row("2026-11-02", 73, 18.5)];

  it("starts from the latest recorded value of the kind, and body fat only counts where it was typed", () => {
    expect(startValue("weight", rows, d("2026-11-04"))).toEqual({ value: 73, day: "2026-11-02" });
    expect(startValue("body-fat", rows, d("2026-11-04"))).toEqual({ value: 18.5, day: "2026-11-02" });
    expect(startValue("body-fat", [row("2026-10-20", 74.5)], d("2026-11-04"))).toBeNull();
    // An imported history longer than ten years does not hide the recent weights.
    expect(startValue("weight", [row("2009-01-01", 80), ...rows], d("2026-11-04"))).toEqual({ value: 73, day: "2026-11-02" });
  });

  it("derives the direction from the start and refuses a target equal to it", () => {
    const base = { id: "g1", kind: "weight", deadline: null, rows, today: d("2026-11-04") } as const;
    const down = newGoal({ ...base, target: 70 });
    expect(down).toMatchObject({ ok: true, value: { direction: "decrease", startValue: 73, startDay: "2026-11-02", target: 70, unit: "kg" } });
    expect(newGoal({ ...base, target: 75 })).toMatchObject({ ok: true, value: { direction: "increase" } });
    expect(newGoal({ ...base, target: 73 })).toEqual({ ok: false, error: "same-as-start" });
    expect(newGoal({ ...base, target: null })).toEqual({ ok: false, error: "bad-target" });
    expect(newGoal({ ...base, target: 70, deadline: d("2026-11-01") })).toEqual({ ok: false, error: "bad-deadline" });
    expect(newGoal({ ...base, target: 70, rows: [] })).toEqual({ ok: false, error: "no-start" });
  });

  it("measures weight by the domain's daily series and body fat by the typed values", () => {
    expect([...goalValues("weight", rows, d("2026-10-15"), d("2026-11-04"))]).toEqual([[d("2026-10-20"), 74.5], [d("2026-11-02"), 73]]);
    expect([...goalValues("body-fat", rows, d("2026-10-15"), d("2026-11-04"))]).toEqual([[d("2026-11-02"), 18.5]]);
  });

  it("body fat follows the same rules as the weight: no reading out of protocol, the check-in before intervals.icu, no 0 % (SNW-7600)", () => {
    const mixed = [
      row("2026-10-22", 75, 21.7),
      row("2026-10-25", 75, 14.8, "a", { outOfProtocol: true }),
      row("2026-10-26", 75, 21.4, "a"),
      row("2026-10-26", 75, 12, "b", { source: "intervals" }),
      row("2026-10-27", 75, 0),
    ];
    expect([...goalValues("body-fat", mixed, d("2026-10-22"), d("2026-11-04"))]).toEqual([[d("2026-10-22"), 21.7], [d("2026-10-26"), 21.4]]);
    expect(startValue("body-fat", mixed, d("2026-11-04"))).toEqual({ value: 21.4, day: "2026-10-26" });
    expect(startValue("weight", [row("2026-10-22", 75), row("2026-10-25", 60, undefined, "a", { outOfProtocol: true })], d("2026-11-04"))).toEqual({ value: 75, day: "2026-10-22" });
  });
});
