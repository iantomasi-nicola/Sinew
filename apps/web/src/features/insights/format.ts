import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatSigned } from "../checkin/format";
import { INSIGHTS_MESSAGES, type InsightsKey } from "./messages";
import type { Measure } from "./model";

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
  /** «+0,3 kg», or «uguale» when nothing is left after rounding. */
  readonly signed: (value: number) => string;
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
  /** The same with its sign, or «uguale». */
  readonly timeDifference: (seconds: number) => string;
  /** A signed figure with its unit text already filled, or «uguale». */
  readonly difference: (value: number, decimals: number, unit: InsightsKey) => string;
  readonly measure: (measure: Measure) => MeasureFormat;
}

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
    const timeDifference = (seconds: number): string => (Math.round(Math.abs(seconds) / 60) === 0 ? t("in.same") : `${seconds < 0 ? "−" : "+"}${time(seconds)}`);
    const difference = (value: number, decimals: number, unit: InsightsKey): string => {
      const text = formatSigned(value, locale, decimals);
      return /^[+−]/.test(text) ? tf(unit, { v: text }) : t("in.same");
    };
    const measure = (id: Measure): MeasureFormat => {
      if (id === "sleep") return { text: (v) => time(v * 60), signed: (v) => timeDifference(v * 60), plot: (v) => v / 60, tick: (v) => number(v, 1), unitName: t("in.c.h") };
      const { unit, decimals, divide = 1 } = WRITTEN[id];
      return {
        text: (v) => tf(`in.u.${unit}`, { v: formatNumber(v / divide, locale, decimals, decimals) }),
        signed: (v) => difference(v / divide, decimals, DIFFERENCE_UNIT[unit] ?? `in.u.${unit}`),
        plot: (v) => v / divide,
        tick: (v) => number(v, 2),
        unitName: t(`in.c.${unit}`),
      };
    };
    return { t, tf, locale, number, time, timeDifference, difference, measure };
  }, [t, locale]);
}
