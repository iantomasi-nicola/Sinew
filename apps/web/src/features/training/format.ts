import type { IsoDate, TrainingPlanError } from "@sinew/domain";
import type { DayStripFormat } from "@sinew/ui";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat, type Format } from "../pantry/format";
import { TRAINING_MESSAGES, type TrainingKey } from "./messages";
import { isKnownSport } from "./training";
import type { Action } from "./training";
import { dateTimeFormat } from "../../i18n/intl";

const BCP47 = { it: "it-IT", en: "en-GB" } as const;

export interface TrainingFormat {
  readonly t: (key: TrainingKey) => string;
  /** `t` with the `{name}` placeholders filled. */
  readonly tf: (key: TrainingKey, values: Readonly<Record<string, string>>) => string;
  readonly fmt: Format;
  readonly weekday: (day: IsoDate, style?: "short" | "long") => string;
  readonly dayLabel: (day: IsoDate) => string;
  readonly dayNumber: (day: IsoDate) => string;
  /** What the shared day strip needs to say its days, its week and its arrows. */
  readonly dayStrip: DayStripFormat;
  readonly sport: (sport: string) => string;
  /** «45 min», «1 h 05», «90 s»; `null` is unknown and reads «?». */
  readonly duration: (seconds: number | null) => string;
  /** «almeno 32 min» when only part of the time is known. */
  readonly timeTotal: (total: { readonly seconds: number | null; readonly knownSeconds: number }) => string;
  /** «4:30 /km». */
  readonly pace: (secondsPerKm: number) => string;
  readonly distance: (meters: number) => string;
  readonly action: (action: Action) => string;
  readonly planError: (error: TrainingPlanError) => string;
  /** «giorno» with the date: «sabato 7 nov». */
  readonly dateTime: (day: IsoDate, startMinute?: number) => string;
}

/** How days, durations, paces, sports and the words of an action are written in the chosen language. */
export function useTrainingFormat(): TrainingFormat {
  const t = useCatalog(TRAINING_MESSAGES);
  const fmt = useFormat();
  const { locale } = useLocale();
  return useMemo<TrainingFormat>(() => {
    const tag = BCP47[locale];
    const date = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
    const weekday = (day: IsoDate, style: "short" | "long" = "short"): string => dateTimeFormat(tag, { weekday: style, timeZone: "UTC" }).format(date(day));
    const dayLabel = (day: IsoDate): string => `${weekday(day)} ${fmt.day(day)}`;
    const tf = (key: TrainingKey, values: Readonly<Record<string, string>>): string => fill(t(key), values);
    const duration = (seconds: number | null): string => {
      if (seconds === null) return "?";
      const total = Math.round(seconds);
      const h = Math.floor(total / 3600);
      const m = Math.floor((total % 3600) / 60);
      const s = total % 60;
      if (h > 0) return m === 0 ? `${String(h)} h` : `${String(h)} h ${String(m).padStart(2, "0")}`;
      if (m > 0) return s === 0 ? `${String(m)} min` : `${String(m)} min ${String(s)} s`;
      return `${String(s)} s`;
    };
    const timeTotal = (total: { readonly seconds: number | null; readonly knownSeconds: number }): string =>
      total.seconds !== null ? duration(total.seconds) : total.knownSeconds > 0 ? tf("at-least", { value: duration(total.knownSeconds) }) : "?";
    const pace = (secondsPerKm: number): string => {
      const total = Math.round(secondsPerKm);
      return `${String(Math.floor(total / 60))}:${String(total % 60).padStart(2, "0")} /km`;
    };
    const distance = (meters: number): string => (meters >= 1000 ? `${fmt.number(meters / 1000, 2)} km` : `${fmt.number(meters, 0)} m`);
    const sport = (name: string): string => (isKnownSport(name) ? t(`sport.${name}`) : name);
    const action = (a: Action): string => {
      switch (a.kind) {
        case "move":
        case "copy":
          return tf(`act.${a.kind}`, { name: a.name, to: dayLabel(a.to) });
        case "remove":
        case "lock":
        case "unlock":
          return tf(`act.${a.kind}`, { name: a.name });
        case "move-day":
        case "copy-day":
          return tf(`act.${a.kind}`, { from: dayLabel(a.from), to: dayLabel(a.to) });
        case "swap-days":
          return tf("act.swap-days", { a: dayLabel(a.a), b: dayLabel(a.b) });
      }
    };
    const planError = (error: TrainingPlanError): string => {
      const key = `err.${error}` as TrainingKey;
      return key in TRAINING_MESSAGES.it ? t(key) : t("err.other");
    };
    const dateTime = (day: IsoDate, startMinute?: number): string => {
      const base = `${weekday(day, "long")} ${fmt.day(day)}`;
      if (startMinute === undefined) return base;
      return `${base} ${String(Math.floor(startMinute / 60)).padStart(2, "0")}:${String(startMinute % 60).padStart(2, "0")}`;
    };
    const dayNumber = (day: IsoDate): string => String(Number(day.slice(8)));
    const dayStrip: DayStripFormat = {
      dayLabel,
      weekday,
      dayNumber,
      range: (from, to) => fill(t("weekOf"), { from: fmt.day(from), to: fmt.day(to) }),
      previous: t("prev"),
      next: t("next"),
      here: t("sheet.here"),
    };
    return { t, tf, fmt, weekday, dayLabel, dayNumber, dayStrip, sport, duration, timeTotal, pace, distance, action, planError, dateTime };
  }, [t, fmt, locale]);
}
