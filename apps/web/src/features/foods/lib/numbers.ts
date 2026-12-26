import type { Currency, NutrientKey } from "@sinew/domain";
import { numberFormat, pluralRules } from "../../../i18n/intl";

/** What a typed number is: nothing (a real answer, `null`), a number, or text that cannot be one. */
export type ParsedDecimal =
  | { readonly kind: "empty" }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "invalid"; readonly reason: "negative" | "not-a-number" };

const PLAIN_DECIMAL = /^(\d+[.,]?\d*|[.,]\d+)$/;

/** A comma or a point is a decimal separator; thousands separators, exponents and signs are refused. Empty is `empty`, never 0. */
export function parseDecimal(text: string): ParsedDecimal {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "empty" };
  if (trimmed.startsWith("-")) return PLAIN_DECIMAL.test(trimmed.slice(1).trim()) ? { kind: "invalid", reason: "negative" } : { kind: "invalid", reason: "not-a-number" };
  if (!PLAIN_DECIMAL.test(trimmed)) return { kind: "invalid", reason: "not-a-number" };
  return { kind: "number", value: Number(trimmed.replace(",", ".")) };
}

const MONEY_TEXT = /^(\d{1,9})(?:[.,](\d{1,2}))?$/;

export type ParsedMinor = { readonly kind: "empty" } | { readonly kind: "minor"; readonly minor: number } | { readonly kind: "invalid" };

/** A price typed in major units ("2,30") as whole minor units (230), with no floating point in between. */
export function parseMinorUnits(text: string): ParsedMinor {
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "empty" };
  const match = MONEY_TEXT.exec(trimmed);
  if (match === null) return { kind: "invalid" };
  const major = Number(match[1]);
  const cents = Number((match[2] ?? "").padEnd(2, "0"));
  return { kind: "minor", minor: major * 100 + cents };
}

/** Minor units back into the text a field shows. */
export function minorToText(minor: number): string {
  const major = Math.floor(minor / 100);
  const cents = minor % 100;
  return cents === 0 ? String(major) : `${major}.${String(cents).padStart(2, "0")}`;
}

export function formatMoney(minor: number, currency: Currency, locale: string): string {
  return numberFormat(locale, { style: "currency", currency }).format(minor / 100);
}

/** At most `maximumFractionDigits` decimals, trailing zeros dropped: 12.0 gives "12", 12.34 gives "12.3". */
export function formatAmount(value: number, locale: string, maximumFractionDigits = 1): string {
  return numberFormat(locale, { maximumFractionDigits }).format(value);
}

/** `one` or `other`, by the rules of the language: the key of the message that fits a count. */
export function pluralOf(n: number, locale: string): "one" | "other" {
  return pluralRules(locale).select(n) === "one" ? "one" : "other";
}

/** The calendar day of a moment on this device, as YYYY-MM-DD. */
export function localIsoDate(epochMs: number): string {
  const day = new Date(epochMs);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}

/** The macros of a food without its energy (the list shows the kcal as the row's figure). */
export function macrosLine(p: Partial<Record<NutrientKey, number | null>>, locale: string, unknown: string): string {
  const show = (value: number | null | undefined): string => (value === null || value === undefined ? unknown : formatAmount(value, locale));
  const nbsp = "\u00a0";
  return `P${nbsp}${show(p.protein)} · C${nbsp}${show(p.carbs)} · G${nbsp}${show(p.fat)}`;
}

/** The energy of a food as the row's key figure: an unknown value is a question mark, never 0. */
export function kcalFigure(p: Partial<Record<NutrientKey, number | null>>, locale: string, unknown: string): string {
  return `${p.kcal === null || p.kcal === undefined ? unknown : formatAmount(p.kcal, locale)}\u00a0kcal`;
}

/** One line of nutrition: an unknown value is a question mark, never 0. */
export function nutritionLine(p: Partial<Record<NutrientKey, number | null>>, locale: string, unknown: string): string {
  const show = (value: number | null | undefined): string => (value === null || value === undefined ? unknown : formatAmount(value, locale));
  // Non-breaking spaces keep each letter with its number when the line wraps.
  const nbsp = "\u00a0";
  return `${show(p.kcal)}${nbsp}kcal · P${nbsp}${show(p.protein)} · C${nbsp}${show(p.carbs)} · G${nbsp}${show(p.fat)}`;
}
