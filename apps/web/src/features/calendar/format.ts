import type { IsoDate } from "@sinew/domain";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import type { DayMarks } from "./calendar";
import { CALENDAR_MESSAGES, type CalendarKey } from "./messages";
import { dateTimeFormat } from "../../i18n/intl";

const BCP47 = { it: "it-IT", en: "en-GB" } as const;

export interface CalendarFormat {
  readonly t: (key: CalendarKey) => string;
  readonly tf: (key: CalendarKey, values: Readonly<Record<string, string>>) => string;
  /** «novembre 2026». */
  readonly month: (day: IsoDate) => string;
  /** «domenica 29 novembre 2026». */
  readonly dayLong: (day: IsoDate) => string;
  /** «29 nov». */
  readonly dayShort: (day: IsoDate) => string;
  /** «lun». */
  readonly weekdayShort: (day: IsoDate) => string;
  /** «lunedì». */
  readonly weekdayLong: (day: IsoDate) => string;
  readonly dayNumber: (day: IsoDate) => string;
  /** What a day holds, in words (the name of a cell for a screen reader); «niente in programma» when nothing. */
  readonly describe: (marks: DayMarks) => string;
}

/** How days and the content of a day are written in the chosen language. */
export function useCalendarFormat(): CalendarFormat {
  const t = useCatalog(CALENDAR_MESSAGES);
  const { locale } = useLocale();
  return useMemo<CalendarFormat>(() => {
    const tag = BCP47[locale];
    const of = (options: Intl.DateTimeFormatOptions) => {
      const format = dateTimeFormat(tag, { ...options, timeZone: "UTC" });
      return (day: IsoDate): string => format.format(new Date(`${day}T00:00:00Z`));
    };
    const tf = (key: CalendarKey, values: Readonly<Record<string, string>>): string => fill(t(key), values);
    const describe = (marks: DayMarks): string => {
      const parts: string[] = [];
      const { meals, workouts } = marks;
      if (meals.state === "planned") parts.push(tf(meals.planned === 1 ? "d.meals.planned.one" : "d.meals.planned.other", { n: String(meals.planned) }));
      if (meals.state === "partial" || meals.state === "done") parts.push(tf("d.meals.eaten", { eaten: String(meals.eaten), planned: String(meals.planned) }));
      if (meals.state === "logged") parts.push(tf(meals.extra === 1 ? "d.meals.logged.one" : "d.meals.logged.other", { n: String(meals.extra) }));
      if (workouts.state !== "none") parts.push(t(`d.workout.${workouts.state}`));
      for (const race of marks.races) parts.push(tf("d.race", { name: race.name }));
      if (marks.skipped) parts.push(t("d.skipped"));
      if (marks.checkedIn) parts.push(t("d.checkedIn"));
      return parts.length === 0 ? t("d.nothing") : parts.join(", ");
    };
    return {
      t,
      tf,
      month: of({ month: "long", year: "numeric" }),
      dayLong: of({ weekday: "long", day: "numeric", month: "long", year: "numeric" }),
      dayShort: of({ day: "numeric", month: "short" }),
      weekdayShort: of({ weekday: "short" }),
      weekdayLong: of({ weekday: "long" }),
      dayNumber: of({ day: "numeric" }),
      describe,
    };
  }, [t, locale]);
}
