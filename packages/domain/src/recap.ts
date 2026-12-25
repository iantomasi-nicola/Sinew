import { addDays, daysBetween, isIsoDate, type IsoDate } from "./calendar";
import type { JournalEntry } from "./journal";
import type { DailyWellness } from "./wellness";

/**
 * Month and year recaps of what the person recorded: counts and plain means of the recorded days, the highest and the lowest value with the
 * days that had it. Nothing here scores, ranks or calls a day «good» or «bad» (for stress the highest value is not the best), and a day
 * without a value is skipped, never counted as 0 (null is not 0). The means are the same as `periodMean`: recorded days only, with how many.
 */
export type RecapField = "mood" | "energy" | "stress" | "sleepQuality";
export const RECAP_FIELDS = ["mood", "energy", "stress", "sleepQuality"] as const satisfies readonly RecapField[];

/** `YYYY-MM`, a real month. */
export type Month = string & { readonly monthBrand: true };

export const isMonth = (value: unknown): value is Month => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
export const monthOf = (day: IsoDate): Month => day.slice(0, 7) as Month;

/** First and last day of a month. */
export function monthRange(month: Month): Readonly<{ from: IsoDate; to: IsoDate }> {
  const from = `${month}-01`;
  if (!isIsoDate(from)) throw new Error(`not a month: ${month}`);
  const next = shiftMonth(month, 1);
  return { from, to: addDays(`${next}-01` as IsoDate, -1) };
}

export function shiftMonth(month: Month, by: number): Month {
  const index = Number(month.slice(0, 4)) * 12 + (Number(month.slice(5, 7)) - 1) + by;
  const year = (index - (index % 12)) / 12;
  return `${String(year).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}` as Month;
}

export type Extreme = Readonly<{ value: number; days: readonly IsoDate[] }>;

export type FeelingRecap = Readonly<{
  from: IsoDate;
  to: IsoDate;
  /** Days in the range. */
  days: number;
  recordedDays: number;
  /** Mean of the recorded days, `null` with none. */
  mean: number | null;
  highest: Extreme | null;
  lowest: Extreme | null;
  /** One cell per day of the range: the value or `null` for «not recorded». */
  cells: readonly Readonly<{ day: IsoDate; value: number | null }>[];
}>;

/** The recap of one feeling from `from` to `to` (inclusive). The last write of a day wins, like everywhere else. */
export function feelingRecap(entries: readonly DailyWellness[], field: RecapField, from: IsoDate, to: IsoDate): FeelingRecap {
  const byDay = new Map<IsoDate, number>();
  for (const e of entries) {
    const v = e[field]?.value;
    if (v !== undefined && e.day >= from && e.day <= to) byDay.set(e.day, v);
  }
  const days = daysBetween(from, to) + 1 > 0 ? daysBetween(from, to) + 1 : 0;
  const cells: { day: IsoDate; value: number | null }[] = [];
  for (let i = 0; i < days; i += 1) {
    const day = addDays(from, i);
    cells.push({ day, value: byDay.get(day) ?? null });
  }
  const values = cells.flatMap((c) => (c.value === null ? [] : [c.value]));
  const extreme = (pick: number): Extreme => ({ value: pick, days: cells.filter((c) => c.value === pick).map((c) => c.day) });
  return {
    from,
    to,
    days,
    recordedDays: values.length,
    mean: values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length,
    highest: values.length === 0 ? null : extreme(values.reduce((a, b) => (b > a ? b : a))),
    lowest: values.length === 0 ? null : extreme(values.reduce((a, b) => (b < a ? b : a))),
    cells,
  };
}

export type YearRecap = Readonly<{
  year: number;
  /** Twelve months; `null` for a month that has not started by `today`. The current month runs to today. */
  months: readonly Readonly<{ month: Month; recap: FeelingRecap | null }>[];
  /** The whole year up to today (or the year's end). */
  total: FeelingRecap;
}>;

export function yearRecap(entries: readonly DailyWellness[], field: RecapField, year: number, today: IsoDate): YearRecap {
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${String(year).padStart(4, "0")}-${String(i + 1).padStart(2, "0")}` as Month;
    const range = monthRange(month);
    return { month, recap: range.from > today ? null : feelingRecap(entries, field, range.from, range.to < today ? range.to : today) };
  });
  const first = `${String(year).padStart(4, "0")}-01-01` as IsoDate;
  const last = `${String(year).padStart(4, "0")}-12-31` as IsoDate;
  return { year, months, total: feelingRecap(entries, field, first, last < today ? last : today < first ? first : today) };
}

export type JournalRecap = Readonly<{ from: IsoDate; to: IsoDate; days: number; notes: number; daysWritten: number; tags: readonly Readonly<{ tag: string; count: number }>[] }>;

/** How many notes, on how many days, and the most used labels (at most `topTags`), from `from` to `to`. */
export function journalRecap(entries: readonly JournalEntry[], from: IsoDate, to: IsoDate, topTags = 5): JournalRecap {
  const inRange = entries.filter((e) => e.day >= from && e.day <= to);
  const counts = new Map<string, number>();
  for (const e of inRange) for (const t of e.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  const tags = [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  return { from, to, days: daysBetween(from, to) + 1 > 0 ? daysBetween(from, to) + 1 : 0, notes: inRange.length, daysWritten: new Set(inRange.map((e) => e.day)).size, tags: tags.slice(0, topTags) };
}
