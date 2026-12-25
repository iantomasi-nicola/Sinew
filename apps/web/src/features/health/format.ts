import { rangePlace, type LabResult, type ReferenceRange } from "@sinew/domain";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";
import { fill, formatNumber } from "../checkin/format";
import { HEALTH_MESSAGES, type HealthKey } from "./messages";

const DECIMAL = /^[-−]?\d+(?:[.,]\d+)?$/;

/** A number typed by a person, with a comma or a dot; `undefined` when empty, `null` when it is not a number. */
export function parseNumber(raw: string): number | undefined | null {
  const text = raw.trim();
  if (text === "") return undefined;
  return DECIMAL.test(text) ? Number(text.replace("−", "-").replace(",", ".")) : null;
}

/** A laboratory result as printed: «12,5», «< 0,5», «>60». */
export function parseResult(raw: string): Readonly<{ value: number; bound?: "below" | "above" }> | undefined | null {
  const text = raw.trim();
  const sign = text.charAt(0);
  const bound = sign === "<" ? "below" : sign === ">" ? "above" : undefined;
  const value = parseNumber(bound === undefined ? text : text.slice(1));
  if (value === undefined) return bound === undefined ? undefined : null;
  return value === null ? null : { value, ...(bound === undefined ? {} : { bound }) };
}

export interface HealthFormat {
  readonly locale: string;
  readonly t: (key: HealthKey) => string;
  readonly tf: (key: HealthKey, values: Readonly<Record<string, string | number>>) => string;
  /** With the decimals that were typed: nothing the laboratory wrote is rounded away. */
  readonly typed: (value: number) => string;
  /** The same for a form field: no thousands separator, so reading it back gives the same number. */
  readonly field: (value: number | undefined) => string;
  readonly num: (value: number, digits: number) => string;
  /** «1 dic 2026»: laboratory reports are months or years apart, so the year is always there. */
  readonly day: (day: string) => string;
  readonly when: (measure: Readonly<{ day: string; time?: string }>) => string;
  readonly result: (r: Pick<LabResult, "value" | "bound" | "unit">) => string;
  /** The range as typed: «30–400», «fino a 5», «da 40». */
  readonly range: (range: ReferenceRange) => string;
  /** Where the value is against the range the person typed, in words. Never what it means. */
  readonly place: (value: number, range: ReferenceRange | undefined, bound?: "below" | "above") => string;
}

export function useHealthFormat(): HealthFormat {
  const t = useCatalog(HEALTH_MESSAGES);
  const { locale } = useLocale();
  return useMemo<HealthFormat>(() => {
    const tf: HealthFormat["tf"] = (key, values) => fill(t(key), values);
    const typed = (value: number): string => formatNumber(value, locale, 10);
    const plain = numberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 });
    const dates = dateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const day = (iso: string): string => dates.format(new Date(`${iso}T00:00:00Z`));
    const range = ({ low, high }: ReferenceRange): string => (low !== undefined && high !== undefined ? tf("hm.range.both", { low: typed(low), high: typed(high) }) : high !== undefined ? tf("hm.range.high", { high: typed(high) }) : tf("hm.range.low", { low: typed(low ?? 0) }));
    return {
      locale,
      t,
      tf,
      typed,
      field: (value) => (value === undefined ? "" : plain.format(value)),
      num: (value, digits) => formatNumber(value, locale, digits),
      day,
      when: (m) => (m.time === undefined ? day(m.day) : `${day(m.day)} · ${m.time}`),
      result: (r) => `${r.bound === undefined ? "" : r.bound === "below" ? "< " : "> "}${typed(r.value)}${r.unit === "" ? "" : ` ${r.unit}`}`,
      range,
      place: (value, limits, bound) => {
        if (limits === undefined) return t("hm.place.none");
        const place = rangePlace(value, limits, bound);
        return tf(place === null ? "hm.place.unsettled" : `hm.place.${place}`, { range: range(limits) });
      },
    };
  }, [t, locale]);
}
