import { useMemo } from "react";
import { useLocale } from "../../i18n/LocaleProvider";
import { useCatalog, type Catalog } from "../../i18n/catalog";
import { sportKey, type IcuCoreKey } from "./messages-core";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";

const BCP47 = { it: "it-IT", en: "en-GB" } as const;

/** Replaces `{name}` in a text. */
export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) => values[name] ?? whole);
}

export interface Format<K extends string = IcuCoreKey> {
  readonly t: (key: K) => string;
  readonly number: (value: number, maxFractionDigits?: number) => string;
  readonly day: (iso: string) => string;
  readonly dateTime: (epochMs: number) => string;
  /** `1 h 05 min`, or `45 min`. */
  readonly duration: (seconds: number) => string;
  readonly distance: (meters: number) => string;
  readonly sport: (sport: string) => string;
}

/**
 * How days, durations, distances and sports are written in the chosen language. `catalog` is the one the caller reads: the screens pass the whole
 * intervals.icu catalog, Today the short one it needs to paint (so the first visit does not carry the screens' texts).
 */
export function useFormat<K extends string>(catalog: Catalog<K | IcuCoreKey>): Format<K | IcuCoreKey> {
  const { locale } = useLocale();
  const t = useCatalog(catalog);
  // Every catalog a caller passes holds the core keys this hook itself says.
  const core = t as (key: IcuCoreKey) => string;
  return useMemo<Format<K | IcuCoreKey>>(() => {
    const tag = BCP47[locale];
    const number = (value: number, maxFractionDigits = 1): string => numberFormat(tag, { maximumFractionDigits: maxFractionDigits }).format(value);
    return {
      t,
      number,
      day: (iso) => dateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)),
      dateTime: (ms) => dateTimeFormat(tag, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ms)),
      duration: (seconds) => {
        const minutes = Math.round(seconds / 60);
        return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
      },
      distance: (meters) => (meters >= 1000 ? `${number(meters / 1000, 2)} ${core("unit.km")}` : `${number(meters, 0)} ${core("unit.m")}`),
      sport: (sport) => {
        const key = sportKey(sport);
        return key === null ? sport : core(key);
      },
    };
  }, [locale, t]);
}
