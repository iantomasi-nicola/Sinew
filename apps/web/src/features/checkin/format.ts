import { isIsoDate, type IsoDate } from "@sinew/domain";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";

/** The calendar day of an instant in the person's own time zone (a weigh-in belongs to the day it was taken, not to a UTC day). */
export function todayIso(nowMs: number): IsoDate {
  const d = new Date(nowMs);
  const text = `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (!isIsoDate(text)) throw new Error(`not a calendar day: ${text}`);
  return text;
}

const DECIMAL = /^\d+(?:[.,]\d+)?$/;

/** A number typed by a person: "72,4" and "72.4" both work. Anything else (empty, text, a sign, an exponent) is `null`. */
export function parseDecimal(text: string): number | null {
  const trimmed = text.trim();
  if (!DECIMAL.test(trimmed)) return null;
  return Number(trimmed.replace(",", "."));
}

export function formatNumber(value: number, locale: string, maxFractionDigits: number, minFractionDigits = 0): string {
  return numberFormat(locale, { maximumFractionDigits: maxFractionDigits, minimumFractionDigits: minFractionDigits }).format(value);
}

/** A signed difference, with a real minus sign, so "+0,3" and "−0,3" read at a glance and "0" has none. */
export function formatSigned(value: number, locale: string, maxFractionDigits: number): string {
  const text = formatNumber(Math.abs(value), locale, maxFractionDigits);
  if (Number(text.replace(",", ".")) === 0) return text;
  return `${value < 0 ? "−" : "+"}${text}`;
}

/** "lun 27 ott" / "Mon, Oct 27": computed in UTC from the calendar day, so the time zone cannot move it. */
export function formatDay(day: IsoDate, locale: string): string {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))] as [number, number, number];
  return dateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "27 ott" / "Oct 27": the short form for chart axes. */
export function formatShortDay(day: IsoDate, locale: string): string {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))] as [number, number, number];
  return dateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Fills `{name}` placeholders of a catalog text. */
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}
