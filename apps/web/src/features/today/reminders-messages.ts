import type { Catalog } from "../../i18n/catalog";

/** The texts of the «Reminders» card of Today. They load with its own chunk, not with the first visit. */
const it = {
  "rm.title": "Promemoria",
  "rm.open": "Integratori",
  "rm.take": "Preso",
  "rm.takeAria": "Segna preso: {names}, {clock}",
  "rm.overdue": "In ritardo",
  "rm.stock": "Scorte in esaurimento",
  "rm.low": "Scorta bassa: circa {days} giorni",
  "rm.low.one": "Scorta bassa: circa 1 giorno",
  "rm.low.zero": "Scorta bassa: meno di un giorno",
  "rm.empty": "Scorta finita",
  "rm.yesterday": "Ieri non presi: {names}",
  "rm.yesterdayMore": "{names} e altri {count}",
  "rm.allDone": "Integratori: tutti presi oggi",
  "rm.noted": "Segnato: {names}.",
  "rm.undo": "Annulla",
  "rm.undone": "Fatto, tolto.",
  "rm.failed": "Non sono riuscito a salvare. Riprova: i dati sono rimasti com'erano.",
} as const;

export type ReminderKey = keyof typeof it;

const en: Record<ReminderKey, string> = {
  "rm.title": "Reminders",
  "rm.open": "Supplements",
  "rm.take": "Taken",
  "rm.takeAria": "Mark taken: {names}, {clock}",
  "rm.overdue": "Late",
  "rm.stock": "Supplies running low",
  "rm.low": "Low stock: about {days} days",
  "rm.low.one": "Low stock: about 1 day",
  "rm.low.zero": "Low stock: less than a day",
  "rm.empty": "Out of stock",
  "rm.yesterday": "Not taken yesterday: {names}",
  "rm.yesterdayMore": "{names} and {count} more",
  "rm.allDone": "Supplements: all taken today",
  "rm.noted": "Marked: {names}.",
  "rm.undo": "Undo",
  "rm.undone": "Done, removed.",
  "rm.failed": "Could not save. Try again: the data stayed as it was.",
};

export const REMINDER_MESSAGES: Catalog<ReminderKey> = { it, en };
