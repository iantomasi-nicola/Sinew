import { addDays, type IsoDate } from "./calendar";
import type { DailyWellness, WellnessField } from "./wellness";

/** One recorded figure per calendar day; `null` means «not recorded», never 0. */
export type DayValue = Readonly<{ day: IsoDate; value: number | null }>;

/**
 * Plain period figures: the mean of the days that HAVE a value, and how many days those are. Days without a value are skipped, never
 * counted as 0. Nothing here says «good» or «bad».
 */
export type PeriodMean = Readonly<{ mean: number | null; recordedDays: number; days: number }>;
export type PeriodComparison = Readonly<{ current: PeriodMean; previous: PeriodMean; difference: number | null }>;

/** The recorded values of the `days` days ending `to`, one per day (the last one listed wins), oldest day first. */
export function recordedValues(values: readonly DayValue[], to: IsoDate, days: number): readonly number[] {
  const from = addDays(to, -(days - 1));
  const byDay = new Map<IsoDate, number>();
  for (const v of values) if (v.value !== null && v.day >= from && v.day <= to) byDay.set(v.day, v.value);
  return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, value]) => value);
}

export function meanOfDays(values: readonly DayValue[], to: IsoDate, days: number): PeriodMean {
  const recorded = recordedValues(values, to, days);
  return { mean: recorded.length === 0 ? null : recorded.reduce((a, b) => a + b, 0) / recorded.length, recordedDays: recorded.length, days };
}

/** The last `days` days and the `days` before them, side by side. The difference exists only when both periods have at least one recorded day. */
export function compareDays(values: readonly DayValue[], to: IsoDate, days: number): PeriodComparison {
  const current = meanOfDays(values, to, days);
  const previous = meanOfDays(values, addDays(to, -days), days);
  return { current, previous, difference: current.mean === null || previous.mean === null ? null : current.mean - previous.mean };
}

/** Days with a value needed in every seven before two periods are put side by side (an engineering choice, said on screen; the same three a weekly weight change asks for). */
export const COMPARE_MIN_DAYS_PER_WEEK = 3;

/** Whether `recorded` of `total` possible days are at least three in seven. */
export function enoughRecorded(recorded: number, total: number): boolean {
  return recorded * 7 >= total * COMPARE_MIN_DAYS_PER_WEEK;
}

const fieldValues = (entries: readonly DailyWellness[], field: WellnessField): readonly DayValue[] => entries.map((e) => ({ day: e.day, value: e[field]?.value ?? null }));

export function periodMean(entries: readonly DailyWellness[], field: WellnessField, to: IsoDate, days: number): PeriodMean {
  return meanOfDays(fieldValues(entries, field), to, days);
}

export function comparePeriods(entries: readonly DailyWellness[], field: WellnessField, to: IsoDate, days: number): PeriodComparison {
  return compareDays(fieldValues(entries, field), to, days);
}
