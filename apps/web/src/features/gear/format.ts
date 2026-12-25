import type { GearUsage } from "@sinew/domain";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import { GEAR_MESSAGES, type GearKey } from "./messages";

const BCP47 = { it: "it-IT", en: "en-GB" } as const;

export const fill = (text: string, values: Readonly<Record<string, string>>): string => text.replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) => values[name] ?? whole);

export interface GearFormat {
  readonly t: (key: GearKey) => string;
  readonly km: (meters: number) => string;
  readonly hours: (seconds: number) => string;
  readonly day: (iso: string) => string;
  readonly usage: (u: GearUsage) => { readonly text: string; readonly ratio: number | null; readonly reached: boolean };
}

export function useGearFormat(): GearFormat {
  const { locale } = useLocale();
  const t = useCatalog(GEAR_MESSAGES);
  return useMemo<GearFormat>(() => {
    const tag = BCP47[locale];
    const n = (v: number, d: number): string => numberFormat(tag, { maximumFractionDigits: d }).format(v);
    const km = (m: number): string => n(m / 1000, 1);
    const hours = (s: number): string => n(s / 3600, 1);
    return {
      t,
      km,
      hours,
      day: (iso) => dateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`)),
      usage: (u) => {
        if (u.distanceLimit !== undefined) return { text: fill(t("gr.limit"), { used: km(u.distanceLimit.used), limit: km(u.distanceLimit.limit), unit: t("gr.unit.km") }), ratio: u.distanceLimit.ratio, reached: u.distanceLimit.reached };
        if (u.timeLimit !== undefined) return { text: fill(t("gr.limit"), { used: hours(u.timeLimit.used), limit: hours(u.timeLimit.limit), unit: t("gr.unit.h") }), ratio: u.timeLimit.ratio, reached: u.timeLimit.reached };
        return { text: `${km(u.meters)} ${t("gr.unit.km")} · ${t("gr.noLimit")}`, ratio: null, reached: false };
      },
    };
  }, [locale, t]);
}
