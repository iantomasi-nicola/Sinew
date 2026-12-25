import type { IsoDate } from "@sinew/domain";
import { useMemo } from "react";
import { dateTimeFormat } from "../../i18n/intl";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatSigned } from "../checkin/format";
import { INSIGHTS_MESSAGES, type InsightsKey } from "./messages";
import { yearEarlierFits, type Measure } from "./model";

type Unit = "kg" | "percent" | "kcal" | "g" | "l" | "bpm" | "ms" | "of5" | "of10";
/** How a measure is written: its unit, its decimals and what one unit is worth in the stored one (water is kept in ml). */
const WRITTEN: Readonly<Record<Exclude<Measure, "sleep">, { readonly unit: Unit; readonly decimals: number; readonly divide?: number }>> = {
  weight: { unit: "kg", decimals: 1 },
  bodyFat: { unit: "percent", decimals: 1 },
  kcal: { unit: "kcal", decimals: 0 },
  protein: { unit: "g", decimals: 0 },
  carbs: { unit: "g", decimals: 0 },
  fat: { unit: "g", decimals: 0 },
  water: { unit: "l", decimals: 1, divide: 1000 },
  restingHeartRate: { unit: "bpm", decimals: 0 },
  hrvRmssd: { unit: "ms", decimals: 0 },
  hrvSdnn: { unit: "ms", decimals: 0 },
  hrvUnspecified: { unit: "ms", decimals: 0 },
  mood: { unit: "of5", decimals: 1 },
  energy: { unit: "of5", decimals: 1 },
  stress: { unit: "of5", decimals: 1 },
  sleepQuality: { unit: "of5", decimals: 1 },
  doms: { unit: "of10", decimals: 1 },
};
/** A difference reads in the plain unit: points for a percentage or a scale. */
const DIFFERENCE_UNIT: Readonly<Partial<Record<Unit, InsightsKey>>> = { percent: "in.u.points", of5: "in.u.plain", of10: "in.u.plain" };

export interface MeasureFormat {
  /** «71,8 kg», «7 h 12». */
  readonly text: (value: number) => string;
  /** «+0,3 kg» between the two figures AS WRITTEN, so the change always adds up on screen; «uguale» when they read the same. */
  readonly change: (now: number, before: number) => string;
  /** The value on the chart's axis, in the unit the chart names. */
  readonly plot: (value: number) => number;
  readonly tick: (value: number) => string;
  readonly unitName: string;
}

export interface InsightsFormat {
  readonly t: (key: InsightsKey) => string;
  readonly tf: (key: InsightsKey, values: Readonly<Record<string, string | number>>) => string;
  readonly locale: string;
  readonly number: (value: number, decimals: number) => string;
  /** «3 h 20», «45 min»: minutes, without seconds. */
  readonly time: (seconds: number) => string;
  /** The change between two times as written, or «uguale». */
  readonly timeChange: (now: number, before: number) => string;
  /** The change between two figures as written with `decimals`, with its unit text already filled, or «uguale». */
  readonly change: (now: number, before: number, decimals: number, unit: InsightsKey) => string;
  readonly measure: (measure: Measure) => MeasureFormat;
}

/** The value the person reads, taken from the formatter that writes it: rounding it any other way disagrees on numbers like 71.6499… and 72.05. */
const asWritten = (value: number, decimals: number): number => Number(formatNumber(value, "en-US", decimals).replaceAll(",", ""));

/** «24 dic 2026»: a day with its year, for what is read away from the screen (a sheet on paper, a window a year earlier). */
export const formatDayWithYear = (day: IsoDate, locale: string): string => dateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

export function useInsightsFormat(): InsightsFormat {
  const t = useCatalog(INSIGHTS_MESSAGES);
  const { locale } = useLocale();
  return useMemo(() => {
    const tf = (key: InsightsKey, values: Readonly<Record<string, string | number>>): string => fill(t(key), values);
    const number = (value: number, decimals: number): string => formatNumber(value, locale, decimals);
    const time = (seconds: number): string => {
      const minutes = Math.round(Math.abs(seconds) / 60);
      const h = Math.floor(minutes / 60);
      return h === 0 ? `${minutes} min` : minutes % 60 === 0 ? `${h} h` : `${h} h ${String(minutes % 60).padStart(2, "0")}`;
    };
    const timeChange = (now: number, before: number): string => {
      const minutes = Math.round(now / 60) - Math.round(before / 60);
      return minutes === 0 ? t("in.same") : `${minutes < 0 ? "−" : "+"}${time(minutes * 60)}`;
    };
    const change = (now: number, before: number, decimals: number, unit: InsightsKey): string => {
      const text = formatSigned(asWritten(now, decimals) - asWritten(before, decimals), locale, decimals);
      return /^[+−]/.test(text) ? tf(unit, { v: text }) : t("in.same");
    };
    const measure = (id: Measure): MeasureFormat => {
      if (id === "sleep") return { text: (v) => time(v * 60), change: (a, b) => timeChange(a * 60, b * 60), plot: (v) => v / 60, tick: (v) => number(v, 1), unitName: t("in.c.h") };
      const { unit, decimals, divide = 1 } = WRITTEN[id];
      return {
        text: (v) => tf(`in.u.${unit}`, { v: formatNumber(v / divide, locale, decimals, decimals) }),
        change: (a, b) => change(a / divide, b / divide, decimals, DIFFERENCE_UNIT[unit] ?? `in.u.${unit}`),
        plot: (v) => v / divide,
        tick: (v) => number(v, 2),
        unitName: t(`in.c.${unit}`),
      };
    };
    return { t, tf, locale, number, time, timeChange, change, measure };
  }, [t, locale]);
}

/** The words of every «before» line, for a period whose only comparison is the same dates a year earlier (see `compareShift`). */
const YEAR_BASIS: Readonly<Partial<Record<InsightsKey, InsightsKey>>> = {
  "in.lead": "in.leadYear",
  "in.recap.emptyBody": "in.recap.emptyBodyYear",
  "in.before": "in.yearAgo",
  "in.beforeNone": "in.yearAgoNone",
  "in.beforeUncovered": "in.yearAgoUncovered",
  "in.beforeFew": "in.yearAgoFew",
  "in.chartOf": "in.chartOfYear",
  "in.chartRolling": "in.chartRollingYear",
  "in.chartWeekly": "in.chartWeeklyYear",
  "in.chart.previous": "in.chart.lastYear",
  "in.needBefore": "in.needYear",
  "in.t.before": "in.t.year",
  "in.t.uncovered": "in.t.uncoveredYear",
  "in.s.shortBefore": "in.s.shortYear",
  "in.how.year": "in.how.yearOnly",
};

/**
 * The format for a period of `days`: the same, except that from 183 days the comparison is the same dates a year earlier, and every line says so
 * instead of «before». One table here, so no screen has its own idea of what the comparison is.
 */
export function againstYear(f: InsightsFormat, days: number): InsightsFormat {
  if (yearEarlierFits(days)) return f;
  const swap = (key: InsightsKey): InsightsKey => YEAR_BASIS[key] ?? key;
  return { ...f, t: (key) => f.t(swap(key)), tf: (key, values) => f.tf(swap(key), values) };
}
