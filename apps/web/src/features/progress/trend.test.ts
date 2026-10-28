import { addDays, createWeighIn, isIsoDate, type IsoDate, type WeighIn, type WeighInSource } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { weightTrend } from "./trend";

const TODAY = "2026-10-28" as IsoDate;
let n = 0;
function weigh(offset: number, weightKg: number, source: WeighInSource = "manual"): WeighIn {
  const day = addDays(TODAY, offset);
  const made = createWeighIn({ id: `w${++n}`, day, weightKg, source });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

// Previous block (days -13..-7): 73.0, 72.8, 72.6. Current block (days -6..0): 72.4, 72.2, 72.0, 72.2.
const SERIES = [weigh(-13, 73.0), weigh(-10, 72.8), weigh(-8, 72.6), weigh(-6, 72.4), weigh(-3, 72.2), weigh(-1, 72.0), weigh(0, 72.2)];

function trend(weighIns: readonly WeighIn[], days: number) {
  const result = weightTrend(weighIns, TODAY, days);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe("weightTrend", () => {
  it("computes the 7-day mean and the weekly change by hand", () => {
    const t = trend(SERIES, 14);
    // Mean of the last 7 days: (72.4 + 72.2 + 72.0 + 72.2) / 4 = 288.8 / 4 = 72.2, from 4 weigh-ins.
    expect(t.currentAverage).toBeCloseTo(72.2, 9);
    expect(t.currentSamples).toBe(4);
    // The 7 days before: (73.0 + 72.8 + 72.6) / 3 = 72.8, so the week moved by 72.2 - 72.8 = -0.6.
    expect(t.weeklyChangeKg).toBeCloseTo(-0.6, 9);
    expect(t.daysWithWeight).toBe(7);
    expect(t.days).toBe(14);
  });

  it("gives one daily point per day with null for a day without a weight, never 0", () => {
    const t = trend(SERIES, 14);
    expect(t.daily).toHaveLength(14);
    expect(t.daily[0]).toEqual({ day: addDays(TODAY, -13), weightKg: 73 });
    expect(t.daily[1]).toEqual({ day: addDays(TODAY, -12), weightKg: null });
    expect(t.daily.at(-1)).toEqual({ day: TODAY, weightKg: 72.2 });
  });

  it("averages a window that ends on a given day (day -3: 72.6, 72.4, 72.2 over days -9..-3, so 72.4)", () => {
    const t = trend(SERIES, 14);
    const point = t.average.find((p) => p.day === addDays(TODAY, -3));
    expect(point?.average).toBeCloseTo(72.4, 9);
    expect(point?.samples).toBe(3);
  });

  it("splits the range into 7-day blocks, newest last, and has no verdict where the week before is empty", () => {
    const t = trend(SERIES, 14);
    expect(t.weeks.map((w) => w.end)).toEqual([addDays(TODAY, -7), TODAY]);
    expect(t.weeks[0]?.changeKg).toBeNull();
    expect(t.weeks[1]?.changeKg).toBeCloseTo(-0.6, 9);
  });

  it("gives no weekly change when a week has fewer than three weigh-ins", () => {
    const thin = [weigh(-13, 73.0), weigh(-10, 72.8), weigh(-8, 72.6), weigh(-6, 72.4), weigh(0, 72.2)];
    const t = trend(thin, 14);
    expect(t.currentAverage).toBeCloseTo(72.3, 9);
    expect(t.weeklyChangeKg).toBeNull();
  });

  it("has no mean and no change without any weigh-in in the last 7 days", () => {
    const t = trend([weigh(-20, 70)], 7);
    expect(t.currentAverage).toBeNull();
    expect(t.currentSamples).toBe(0);
    expect(t.weeklyChangeKg).toBeNull();
    expect(t.daysWithWeight).toBe(0);
  });

  it("never lets a weight read from intervals.icu replace a typed one, whatever the listing order", () => {
    const typed = weigh(0, 72.2, "manual");
    const imported = weigh(0, 75, "intervals");
    for (const order of [[typed, imported], [imported, typed]]) {
      const t = trend(order, 7);
      expect(t.daily.at(-1)?.weightKg).toBe(72.2);
    }
    // A day with only the import counts with the import.
    expect(trend([weigh(-1, 71.9, "intervals")], 7).daily.at(-2)?.weightKg).toBe(71.9);
  });

  it("covers a 90-day range in twelve weekly blocks", () => {
    const t = trend(SERIES, 90);
    expect(t.weeks).toHaveLength(12);
    expect(t.daily).toHaveLength(90);
    expect(isIsoDate(t.from)).toBe(true);
    expect(t.from).toBe(addDays(TODAY, -89));
  });
});
