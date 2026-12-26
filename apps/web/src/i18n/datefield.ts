import type { IsoDate } from "@sinew/domain";
import type { DateFieldFormat } from "@sinew/ui";
import { useMemo } from "react";
import { dateTimeFormat } from "./intl";
import { useLocale } from "./LocaleProvider";
import type { Locale } from "./messages";

type DateKey = keyof DateFieldFormat["messages"];

const MESSAGES: Readonly<Record<Locale, Readonly<Record<DateKey, string>>>> = {
  it: {
    open: "Scegli dal calendario",
    picker: "Calendario",
    today: "Oggi",
    yesterday: "Ieri",
    previousDay: "Giorno prima",
    nextDay: "Giorno dopo",
    previousMonth: "Mese prima",
    nextMonth: "Mese dopo",
    previousYear: "Anno prima",
    nextYear: "Anno dopo",
    invalid: "Non è una data valida: scrivi giorno, mese e anno (gg/mm/aaaa).",
    tooEarly: "Data troppo anticipata per questo campo.",
    tooLate: "Data troppo in avanti per questo campo.",
  },
  en: {
    open: "Pick from the calendar",
    picker: "Calendar",
    today: "Today",
    yesterday: "Yesterday",
    previousDay: "Day before",
    nextDay: "Day after",
    previousMonth: "Month back",
    nextMonth: "Month forward",
    previousYear: "Year back",
    nextYear: "Year forward",
    invalid: "That is not a valid date: write month, day and year (mm/dd/yyyy).",
    tooEarly: "That date is too early for this field.",
    tooLate: "That date is too far ahead for this field.",
  },
};

const PLACEHOLDER: Readonly<Record<Locale, string>> = { it: "gg/mm/aaaa", en: "mm/dd/yyyy" };

function utc(day: IsoDate): Date {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))));
}

/** Everything a `DateField` says, in the language of the app: day first when typing in Italian, month first in English. */
export function dateFieldFormat(locale: Locale): DateFieldFormat {
  const order = locale === "it" ? "dmy" : "mdy";
  const weekday = (index: number): string => dateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, 1 + index)));
  return {
    order,
    placeholder: PLACEHOLDER[locale],
    typed: (day) => (order === "dmy" ? `${day.slice(8)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : `${day.slice(5, 7)}/${day.slice(8)}/${day.slice(0, 4)}`),
    // No weekday: with it the date does not fit half a row of a phone, and the calendar says it.
    long: (day) => dateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(utc(day)),
    dayLabel: (day) => dateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(utc(day)),
    monthTitle: (day) => dateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(utc(day)),
    weekdays: Array.from({ length: 7 }, (_, i) => weekday(i)),
    messages: MESSAGES[locale],
  };
}

export function useDateFieldFormat(): DateFieldFormat {
  const { locale } = useLocale();
  return useMemo(() => dateFieldFormat(locale), [locale]);
}
