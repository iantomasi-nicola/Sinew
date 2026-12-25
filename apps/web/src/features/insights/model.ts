import {
  addDays,
  enoughRecorded,
  exerciseSets,
  intakeSeries,
  meanOfDays,
  recordedValues,
  sorenessSummary,
  SORENESS_GROUPS,
  strengthStats,
  weekdayIndex,
  weightSeries,
  type DailyWellness,
  type DayValue,
  type HrvMethod,
  type IsoDate,
  type PeriodComparison,
  type PeriodMean,
  type Provenance,
  type SorenessDay,
  type SorenessGroup,
  type StrengthStats,
  type WellnessField,
} from "@sinew/domain";
import { meanRmssd, shortNights, type ShortNights } from "@sinew/science";
import type { BodyData } from "../progress/data";
import { observedEnergy } from "../progress/energy";
import { MIN_COVERAGE } from "../progress/nutrition";
import type { Entry } from "../training/log";

/*
  The figures of the Insights screens: what was recorded in a period, next to the same number of days before it. Descriptive arithmetic
  over the domain's own series, plus the two registered figures (SCI-WE-01 short nights, SCI-WE-02 mean rMSSD). No score and no verdict.
  Every period ends YESTERDAY, so a day that is still going on never lowers a mean. Pure: nothing here writes.
*/

/** Whole weeks, so both periods hold the same weekdays. */
export const PERIODS = [7, 28, 84] as const;
export type Period = (typeof PERIODS)[number];
/** The same dates a year earlier, in whole weeks (52 × 7) so the weekdays line up. */
export const YEAR_SHIFT = 364;
/**
 * The longest period whose «a year earlier» window does not touch the period before it: from 183 days the two overlap (2 × 183 > 365), and the year earlier
 * would show the same days twice under two names. Longer periods are compared with the one before only, and the screens say so.
 */
export const YEAR_EARLIER_MAX_DAYS = 182;
export const yearEarlierFits = (days: number): boolean => days <= YEAR_EARLIER_MAX_DAYS;
/**
 * How far back the one comparison of a period reaches, in days. Up to 182 days it is the period right before (`days`), with «a year earlier» beside it.
 * From 183 days the two would overlap, so the same dates 52 weeks earlier (`YEAR_SHIFT`) are the only comparison: same weekdays, same season,
 * and no day counted twice. Every «before» window of the screens reads this one number.
 */
export const compareShift = (days: number): number => (yearEarlierFits(days) ? days : YEAR_SHIFT);

/** The first day with a recorded figure, or `null`: how far back the diary reaches for this measure. */
export function firstRecordedDay(values: readonly DayValue[]): IsoDate | null {
  let first: IsoDate | null = null;
  for (const v of values) if (v.value !== null && (first === null || v.day < first)) first = v.day;
  return first;
}
/** A period of up to 14 days is drawn day by day, up to 42 as the mean of the 7 days ending each day, longer ones as the mean of each week. */
const DAILY_UP_TO = 14;
const ROLLING_UP_TO = 42;
export type ChartMode = "day" | "rolling" | "week";
export const chartMode = (days: number): ChartMode => (days <= DAILY_UP_TO ? "day" : days <= ROLLING_UP_TO ? "rolling" : "week");

/** The switches of the registry entries used here (docs/SCIENTIFIC_METHODS.md). */
export const WELLNESS_SWITCHES = { "SCI-WE-01": true, "SCI-WE-02": true } as const;

export const MEASURES = [
  "weight", "bodyFat",
  "kcal", "protein", "carbs", "fat", "water",
  "sleep", "restingHeartRate", "hrvRmssd", "hrvSdnn", "hrvUnspecified",
  "mood", "energy", "stress", "sleepQuality", "doms",
] as const;
export type Measure = (typeof MEASURES)[number];
export type MeasureValues = Readonly<Record<Measure, readonly DayValue[]>>;

const HRV_METHOD: Readonly<Partial<Record<Measure, HrvMethod>>> = { hrvRmssd: "rmssd", hrvSdnn: "sdnn", hrvUnspecified: "unspecified" };

/** One figure per day for every measure. `null` when the diary cannot be read (a meal points to a food that is gone). */
export function measureValues(data: BodyData, wellness: ReadonlyMap<IsoDate, DailyWellness>, to: IsoDate, length: number): MeasureValues | null {
  // Back to the start of the earliest window shown (the one before, or the same dates a year earlier) and a week more for its first mean.
  const from = addDays(to, -(length - 1 + Math.max(length, YEAR_SHIFT) + 7));
  const weighIns = data.weighIns.map((r) => r.weighIn);
  const weights = weightSeries(weighIns, from, to);
  const fat = weightSeries(weighIns.flatMap((w) => (w.bodyFatPercent === undefined ? [] : [{ ...w, weightKg: w.bodyFatPercent }])), from, to);
  const intake = intakeSeries(data.meals, from, to, data.foods, data.recipes);
  if (!weights.ok || !fat.ok || !intake.ok) return null;
  // A day whose foods lack too much of a nutrient has no figure for it: a lower bound is not the day's intake.
  const nutrient = (key: "kcal" | "protein" | "carbs" | "fat"): DayValue[] =>
    intake.value.days.map((d) => ({ day: d.day, value: d.totals !== null && d.totals.nutrients[key].coverage >= MIN_COVERAGE ? d.totals.nutrients[key].total : null }));
  const days = [...wellness.values()];
  const field = (key: WellnessField): DayValue[] => days.map((d) => ({ day: d.day, value: d[key]?.value ?? null }));
  // One HRV measure per series: two measures are never mixed or converted.
  const hrv = (method: HrvMethod): DayValue[] => days.map((d) => ({ day: d.day, value: d.hrv !== undefined && (d.hrv.method ?? "unspecified") === method ? d.hrv.value : null }));
  return {
    weight: weights.value.map((p) => ({ day: p.day, value: p.weightKg })),
    bodyFat: fat.value.map((p) => ({ day: p.day, value: p.weightKg })),
    kcal: nutrient("kcal"),
    protein: nutrient("protein"),
    carbs: nutrient("carbs"),
    fat: nutrient("fat"),
    water: field("waterMl"),
    sleep: field("sleepMinutes"),
    restingHeartRate: field("restingHeartRate"),
    hrvRmssd: hrv("rmssd"),
    hrvSdnn: hrv("sdnn"),
    hrvUnspecified: hrv("unspecified"),
    mood: field("mood"),
    energy: field("energy"),
    stress: field("stress"),
    sleepQuality: field("sleepQuality"),
    doms: field("doms"),
  };
}

/** The mean of a measure over a period: arithmetic, except rMSSD, whose mean is the registered one (SCI-WE-02) or nothing. */
export function measureMean(measure: Measure, values: readonly DayValue[], to: IsoDate, days: number): PeriodMean {
  const plain = meanOfDays(values, to, days);
  if (HRV_METHOD[measure] !== "rmssd") return plain;
  const made = meanRmssd(recordedValues(values, to, days), days, { enabled: WELLNESS_SWITCHES["SCI-WE-02"] });
  return { ...plain, mean: made.status === "ok" ? made.value.value : null };
}

export interface Comparison extends PeriodComparison {
  /** Whether both periods have enough recorded days to be put side by side: without it `difference` is `null`. */
  readonly comparable: boolean;
  /** The same dates a year earlier. `recordedDays` is 0 where the diary does not reach back that far. */
  readonly lastYear: PeriodMean & { readonly comparable: boolean; readonly difference: number | null };
}

export function compareMeasure(measure: Measure, values: readonly DayValue[], to: IsoDate, days: number): Comparison {
  const current = measureMean(measure, values, to, days);
  const previous = measureMean(measure, values, addDays(to, -compareShift(days)), days);
  const comparable = enoughRecorded(current.recordedDays, days) && enoughRecorded(previous.recordedDays, days);
  const year: PeriodMean = yearEarlierFits(days) ? measureMean(measure, values, addDays(to, -YEAR_SHIFT), days) : { mean: null, recordedDays: 0, days };
  const yearComparable = enoughRecorded(year.recordedDays, days) && enoughRecorded(current.recordedDays, days);
  const lastYear = { ...year, comparable: yearComparable, difference: yearComparable && current.mean !== null && year.mean !== null ? current.mean - year.mean : null };
  return { current, previous, comparable, lastYear, difference: comparable && current.mean !== null && previous.mean !== null ? current.mean - previous.mean : null };
}

export interface ChartPoint {
  readonly x: IsoDate;
  readonly y: number | null;
}

/**
 * The points of one chart: this period, the one before it and the same dates a year earlier, laid over the same dates so day 1 sits on day 1.
 * A short period shows its days. Up to six weeks each day shows the mean of the seven days ending there, longer ones the mean of each week:
 * single days would hide the direction. A mean needs enough recorded days, otherwise the point is missing.
 */
export function chartPoints(measure: Measure, values: readonly DayValue[], to: IsoDate, days: number): { readonly current: readonly ChartPoint[]; readonly previous: readonly ChartPoint[]; readonly lastYear: readonly ChartPoint[] } {
  const byDay = new Map(values.map((v) => [v.day, v.value]));
  const mode = chartMode(days);
  const weekMean = (last: IsoDate): number | null => {
    const week = measureMean(measure, values, last, 7);
    return enoughRecorded(week.recordedDays, 7) ? week.mean : null;
  };
  const step = mode === "week" ? 7 : 1;
  const count = mode === "week" ? Math.floor(days / 7) : days;
  const line = (end: IsoDate, shift: number): ChartPoint[] =>
    Array.from({ length: count }, (_, i) => {
      const day = addDays(end, -step * (count - 1 - i));
      return { x: addDays(day, shift), y: mode === "day" ? (byDay.get(day) ?? null) : weekMean(day) };
    });
  return { current: line(to, 0), previous: line(addDays(to, -compareShift(days)), compareShift(days)), lastYear: yearEarlierFits(days) ? line(addDays(to, -YEAR_SHIFT), YEAR_SHIFT) : [] };
}

/** SCI-WE-01 for the period and the one before: `null` when no night was recorded. */
export function shortNightsIn(sleep: readonly DayValue[], to: IsoDate, days: number): { readonly current: ShortNights | null; readonly previous: ShortNights | null } {
  const count = (end: IsoDate): ShortNights | null => {
    const made = shortNights(recordedValues(sleep, end, days), { enabled: WELLNESS_SWITCHES["SCI-WE-01"] });
    return made.status === "ok" ? made.value : null;
  };
  return { current: count(to), previous: count(addDays(to, -compareShift(days))) };
}

export interface WeekdayMean {
  /** 0 is Monday. */
  readonly weekday: number;
  readonly mean: number | null;
}

/** The mean of each weekday, Monday first; `null` for a weekday recorded less than three times in seven. A period under two weeks has no weekday means. */
export function weekdayMeans(values: readonly DayValue[], to: IsoDate, days: number): readonly WeekdayMean[] | null {
  if (days < 14) return null;
  const from = addDays(to, -(days - 1));
  return Array.from({ length: 7 }, (_, weekday) => {
    const found = values.flatMap((v) => (v.value !== null && v.day >= from && v.day <= to && weekdayIndex(v.day) === weekday ? [v.value] : []));
    return { weekday, mean: enoughRecorded(found.length, days / 7) ? found.reduce((a, b) => a + b, 0) / found.length : null };
  });
}

export interface Need {
  readonly kcal: number;
  readonly provenance: Provenance;
  readonly sigma: number | null;
  readonly windowDays: number;
}

/** The energy need observed from weight and diary (SCI-EN-06) at the end of the period, and at the end of the one before when the two windows share no day. */
export function observedNeeds(data: BodyData, to: IsoDate, days: number): { readonly current: Need | null; readonly previous: Need | null } {
  const weighIns = data.weighIns.map((r) => r.weighIn);
  const at = (day: IsoDate): Need | null => {
    const o = observedEnergy(weighIns, data.meals, data.foods, data.recipes, day);
    if (o.status !== "ok") return null;
    return { kcal: o.tdee.value, provenance: o.tdee.provenance, sigma: o.tdee.uncertainty?.kind === "sigma" ? o.tdee.uncertainty.sigma : null, windowDays: o.counts.windowDays };
  };
  const current = at(to);
  return { current, previous: current === null || current.windowDays > compareShift(days) ? null : at(addDays(to, -compareShift(days))) };
}

export interface TrainingTotals {
  readonly sessions: number;
  readonly seconds: number;
  /** Metres of the sessions that have a distance; `null` when none has one (not 0). */
  readonly meters: number | null;
}

export interface TrainingRow {
  /** The sport of an activity, or `null` for the sessions guided live by Sinew, which have none. */
  readonly sport: string | null;
  readonly current: TrainingTotals;
  /** `null` when the log did not cover the whole period before. */
  readonly previous: TrainingTotals | null;
}

export interface TrainingBucket {
  /** The day, or the last day of the week. */
  readonly day: IsoDate;
  readonly seconds: number | null;
}

export interface TrainingInsight {
  readonly current: TrainingTotals;
  readonly previous: TrainingTotals | null;
  /** The same dates a year earlier; `null` when the log did not reach back that far. */
  readonly lastYear: TrainingTotals | null;
  readonly sports: readonly TrainingRow[];
  /** Time by day for a week, by week for longer periods. Before the first recorded session it is unknown, not zero. */
  readonly buckets: readonly TrainingBucket[];
}

function totals(entries: readonly Entry[], to: IsoDate, days: number): TrainingTotals {
  const from = addDays(to, -(days - 1));
  let sessions = 0;
  let seconds = 0;
  let meters: number | null = null;
  for (const e of entries) {
    if (e.day < from || e.day > to) continue;
    sessions += 1;
    seconds += e.seconds;
    if (e.kind === "activity" && e.meters !== undefined) meters = (meters ?? 0) + e.meters;
  }
  return { sessions, seconds, meters };
}

const sportOf = (e: Entry): string | null => (e.kind === "activity" ? e.sport : null);

/** `null` when nothing was ever recorded up to `to`. A day without sessions inside the log is a day of 0 minutes; before the first one nothing is known. */
export function trainingInsight(entries: readonly Entry[], to: IsoDate, days: number): TrainingInsight | null {
  let first: IsoDate | null = null;
  for (const e of entries) if (e.day <= to && (first === null || e.day < first)) first = e.day;
  if (first === null) return null;
  const start = first;
  const before = addDays(to, -compareShift(days));
  const from = addDays(before, -(days - 1));
  const covered = start <= from;
  const inside = entries.filter((e) => e.day >= from && e.day <= to);
  const names = [...new Set(inside.map(sportOf))];
  const sports = names
    .map((sport): TrainingRow => {
      const own = inside.filter((e) => sportOf(e) === sport);
      return { sport, current: totals(own, to, days), previous: covered ? totals(own, before, days) : null };
    })
    .sort((a, b) => b.current.seconds - a.current.seconds || (a.sport ?? "").localeCompare(b.sport ?? ""));
  const step = chartMode(days) === "day" ? 1 : 7;
  const buckets = Array.from({ length: Math.floor(days / step) }, (_, i): TrainingBucket => {
    const day = addDays(to, -step * (Math.floor(days / step) - 1 - i));
    return { day, seconds: addDays(day, -(step - 1)) < start && totals(entries, day, step).sessions === 0 ? null : totals(entries, day, step).seconds };
  });
  const yearEnd = addDays(to, -YEAR_SHIFT);
  const lastYear = yearEarlierFits(days) && start <= addDays(yearEnd, -(days - 1)) ? totals(entries, yearEnd, days) : null;
  return { current: totals(entries, to, days), previous: covered ? totals(entries, before, days) : null, lastYear, sports, buckets };
}

const DAY_MS = 86_400_000;

export interface StrengthInsight {
  readonly current: StrengthStats;
  /** `null` when the live sessions did not cover the whole period before. */
  readonly previous: StrengthStats | null;
  /** The same dates a year earlier (52 weeks): `null` when the live sessions did not reach back that far, or when the period is too long to show it (`yearEarlierFits`). */
  readonly lastYear: StrengthStats | null;
}

/** Strength sets of the period and of the one before, from the live sessions. `endMs` is the last instant of the period's last day. `null` without any set in the two periods. */
export function strengthInsight(data: BodyData, days: number, endMs: number): StrengthInsight | null {
  const sets = exerciseSets(data.sessions);
  const current = strengthStats(sets, days / 7, endMs);
  const previous = strengthStats(sets, days / 7, endMs - compareShift(days) * DAY_MS);
  if (current.sets === 0 && previous.sets === 0) return null;
  // `exerciseSets` lists the oldest session first.
  const firstMs = sets[0]?.atMs ?? endMs;
  const reaches = (shift: number): boolean => firstMs <= endMs - (shift + days - 1) * DAY_MS;
  const lastYear = yearEarlierFits(days) && reaches(YEAR_SHIFT) ? strengthStats(sets, days / 7, endMs - YEAR_SHIFT * DAY_MS) : null;
  return { current, previous: reaches(compareShift(days)) ? previous : null, lastYear };
}

export interface SoreRow {
  readonly group: SorenessGroup;
  readonly current: number;
  readonly previous: number;
}

export interface SorenessInsight {
  readonly recordedDays: number;
  readonly previousRecordedDays: number;
  /** Only the groups that were sore in one of the two periods, most days first. */
  readonly rows: readonly SoreRow[];
}

export function sorenessInsight(days: readonly SorenessDay[], to: IsoDate, period: number): SorenessInsight | null {
  const now = sorenessSummary(days, to, period);
  const before = sorenessSummary(days, addDays(to, -compareShift(period)), period);
  if (now.recordedDays === 0) return null;
  const rows = SORENESS_GROUPS.map((group) => ({ group, current: now.soreDays[group], previous: before.soreDays[group] }))
    .filter((r) => r.current > 0 || r.previous > 0)
    .sort((a, b) => b.current - a.current || b.previous - a.previous);
  return { recordedDays: now.recordedDays, previousRecordedDays: before.recordedDays, rows };
}
