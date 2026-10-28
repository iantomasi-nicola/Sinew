import {
  addDays,
  err,
  movingAverage,
  ok,
  weeklyChange,
  weightSeries,
  type AveragePoint,
  type IsoDate,
  type Result,
  type WeighIn,
  type WeightPoint,
} from "@sinew/domain";

/**
 * Descriptive arithmetic on recorded weights (the domain's own series, mean and weekly change): no physiological
 * formula, so nothing here belongs in the scientific registry.
 */
/** The trend is the mean of the last seven days: one week evens out water and meals without hiding a real change. */
export const TREND_WINDOW_DAYS = 7;
/** A week counts in a weekly change only with this many weigh-ins (an engineering choice, shown as a rule on screen). */
export const WEEKLY_MIN_SAMPLES = 3;

export interface WeekChange {
  /** Last day of the 7-day block. */
  readonly end: IsoDate;
  /** Mean of the block minus mean of the block before, kg; `null` when either has too few weigh-ins. */
  readonly changeKg: number | null;
}

export interface WeightTrend {
  readonly from: IsoDate;
  readonly to: IsoDate;
  /** One point per day of the range; `null` where nothing was recorded. */
  readonly daily: readonly WeightPoint[];
  /** The 7-day mean ending each day of the range. */
  readonly average: readonly AveragePoint[];
  /** The 7-day mean ending today; `null` without a weigh-in in those days. */
  readonly currentAverage: number | null;
  /** Weigh-ins in the 7 days that make that mean. */
  readonly currentSamples: number;
  /** This week's mean minus last week's; `null` when either week has too few weigh-ins. */
  readonly weeklyChangeKg: number | null;
  /** Newest week last. */
  readonly weeks: readonly WeekChange[];
  /** Days of the range with a weight, out of `days`. */
  readonly daysWithWeight: number;
  readonly days: number;
}

/** The trend over the last `days` days ending `today`. Several weigh-ins on a day are resolved by the domain (a typed one beats intervals.icu). */
export function weightTrend(weighIns: readonly WeighIn[], today: IsoDate, days: number): Result<WeightTrend, "range"> {
  const from = addDays(today, -(days - 1));
  // Two weeks before the range, so the first average and the oldest weekly change have their full windows.
  const series = weightSeries(weighIns, addDays(from, -2 * TREND_WINDOW_DAYS), today);
  if (!series.ok) return err("range");
  const all = series.value;
  const averaged = movingAverage(all, TREND_WINDOW_DAYS);
  if (!averaged.ok) return err("range");
  const inRange = (p: { readonly day: IsoDate }): boolean => p.day >= from;
  const daily = all.filter(inRange);
  const average = averaged.value.filter(inRange);
  const last = average.at(-1);

  const blocks = Math.max(1, Math.floor(days / TREND_WINDOW_DAYS));
  const weeks: WeekChange[] = [];
  for (let k = blocks - 1; k >= 0; k -= 1) {
    const end = addDays(today, -k * TREND_WINDOW_DAYS);
    const change = weeklyChange(all.filter((p) => p.day <= end), { minSamples: WEEKLY_MIN_SAMPLES, windowDays: TREND_WINDOW_DAYS });
    weeks.push({ end, changeKg: change.ok ? change.value : null });
  }

  return ok({
    from,
    to: today,
    daily,
    average,
    currentAverage: last?.average ?? null,
    currentSamples: last?.samples ?? 0,
    weeklyChangeKg: weeks.at(-1)?.changeKg ?? null,
    weeks,
    daysWithWeight: daily.filter((p) => p.weightKg !== null).length,
    days,
  });
}
