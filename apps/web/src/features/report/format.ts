import type { Money, NutrientTarget } from "@sinew/domain";
import { fill, formatNumber, formatShortDay } from "../checkin/format";
import type { ReportKey } from "./messages";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";

/** Everything the cards and the shared text need to write a figure in the person's language. */
export interface Fmt {
  readonly locale: string;
  readonly t: (key: ReportKey) => string;
  readonly tf: (key: ReportKey, values: Readonly<Record<string, string | number>>) => string;
  readonly num: (value: number, digits: number) => string;
  readonly day: (day: string) => string;
  /** «lun» / «Mon». */
  readonly weekday: (day: string) => string;
  readonly money: (value: Money) => string;
  /** «1 h 30 min» from seconds. */
  readonly duration: (seconds: number) => string;
  /** The same from minutes (sleep). */
  readonly minutes: (minutes: number) => string;
  /** «max 150 g», «min 120 g», «120–150 g». */
  readonly bound: (target: NutrientTarget) => string;
}

export function makeFmt(locale: string, t: (key: ReportKey) => string): Fmt {
  const tf = (key: ReportKey, values: Readonly<Record<string, string | number>>): string => fill(t(key), values);
  const num = (value: number, digits: number): string => formatNumber(value, locale, digits);
  const minutes = (total: number): string => {
    const rounded = Math.round(total);
    return tf("report.body.duration", { h: Math.floor(rounded / 60), m: rounded % 60 });
  };
  return {
    locale,
    t,
    tf,
    num,
    day: (day) => formatShortDay(day as never, locale),
    weekday: (day) => dateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)),
    money: (value) => numberFormat(locale, { style: "currency", currency: value.currency }).format(value.minor / 100),
    duration: (seconds) => minutes(seconds / 60),
    minutes,
    bound: (target) => {
      if (target.min !== undefined && target.max !== undefined) return tf("report.nutrition.boundRange", { min: num(target.min, 0), max: num(target.max, 0) });
      if (target.max !== undefined) return tf("report.nutrition.boundMax", { value: num(target.max, 0) });
      return tf("report.nutrition.boundMin", { value: num(target.min ?? 0, 0) });
    },
  };
}
