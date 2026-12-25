import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { compareDays, enoughRecorded, meanOfDays, recordedValues, type DayValue } from "./wellness-trend";

const v = (day: string, value: number | null): DayValue => ({ day: day as IsoDate, value });
const to = "2026-12-07" as IsoDate;

describe("figures of a period", () => {
  const values = [v("2026-12-07", 4), v("2026-12-05", 2), v("2026-12-06", null), v("2026-12-04", 9), v("2026-12-03", 0), v("2026-12-08", 100)];
  it("skips days without a value, keeps a real zero, and ignores days outside", () => {
    expect(meanOfDays(values, to, 3)).toEqual({ mean: 3, recordedDays: 2, days: 3 });
    expect(recordedValues(values, to, 5)).toEqual([0, 9, 2, 4]);
  });
  it("puts the period before next to it, without a shared day", () => {
    // Before: 2, 3 and 4 December → 0 and 9 → 4.5.
    expect(compareDays(values, to, 3)).toEqual({ current: { mean: 3, recordedDays: 2, days: 3 }, previous: { mean: 4.5, recordedDays: 2, days: 3 }, difference: -1.5 });
    expect(compareDays([v("2026-12-07", 4)], to, 3).difference).toBeNull();
  });
  it("asks for three recorded days in seven", () => {
    expect([enoughRecorded(2, 7), enoughRecorded(3, 7), enoughRecorded(11, 28), enoughRecorded(12, 28), enoughRecorded(36, 84)]).toEqual([false, true, false, true, true]);
  });
});
