import { addDays, daysBetween, monthOf, monthRange, shiftMonth, type IsoDate, type Month } from "@sinew/domain";

/** The days a question is about, and those before it. It ends yesterday at the latest: a day still going on would lower every mean. */
export interface Span {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly days: number;
}
export interface Period {
  readonly now: Span;
  readonly before: Span;
  /** Whether the two totals can be put side by side: a month still going on has fewer days than the one before. */
  readonly whole: boolean;
}

const span = (from: IsoDate, to: IsoDate): Span => ({ from, to, days: daysBetween(from, to) + 1 });

export function lastDays(today: IsoDate, days: number): Period {
  const to = addDays(today, -1);
  const from = addDays(to, -(days - 1));
  return { now: span(from, to), before: span(addDays(from, -days), addDays(from, -1)), whole: true };
}

/** The latest month with a finished day. */
export const lastMonth = (today: IsoDate): Month => monthOf(addDays(today, -1));

export function monthPeriod(today: IsoDate, month: Month): Period {
  const range = monthRange(month);
  const yesterday = addDays(today, -1);
  const before = monthRange(shiftMonth(month, -1));
  return { now: span(range.from, range.to < yesterday ? range.to : yesterday), before: span(before.from, before.to), whole: range.to <= yesterday };
}
