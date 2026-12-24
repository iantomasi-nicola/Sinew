import { addDays, type IsoDate } from "./calendar";
import type { DailyWellness, WellnessField } from "./wellness";

/**
 * Plain period figures for a recorded feeling (mood, energy, stress, productivity, sleep quality, DOMS): the mean of the days that
 * HAVE a value, and how many days those are. Days without a value are skipped, never counted as 0. No threshold, no «good» or «bad».
 */
export type PeriodMean = Readonly<{ mean: number | null; recordedDays: number; days: number }>;

export function periodMean(entries: readonly DailyWellness[], field: WellnessField, to: IsoDate, days: number): PeriodMean {
  const from = addDays(to, -(days - 1));
  const byDay = new Map<IsoDate, number>();
  for (const e of entries) {
    const v = e[field]?.value;
    if (v !== undefined && e.day >= from && e.day <= to) byDay.set(e.day, v);
  }
  const values = [...byDay.values()];
  const mean = values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, recordedDays: values.length, days };
}

/** The last `days` days and the `days` before them, side by side. The difference exists only when both periods have at least one recorded day. */
export function comparePeriods(entries: readonly DailyWellness[], field: WellnessField, to: IsoDate, days: number): Readonly<{ current: PeriodMean; previous: PeriodMean; difference: number | null }> {
  const current = periodMean(entries, field, to, days);
  const previous = periodMean(entries, field, addDays(to, -days), days);
  return { current, previous, difference: current.mean === null || previous.mean === null ? null : current.mean - previous.mean };
}
