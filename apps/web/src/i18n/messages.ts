export const LOCALES = ["it", "en"] as const;
export type Locale = (typeof LOCALES)[number];

const it = {
  "skip": "Vai al contenuto",
  "nav.label": "Navigazione principale",
  "nav.pages": "Pagine della sezione",
  "nav.today": "Oggi",
  "nav.food": "Cibo",
  "nav.shopping": "Spesa",
  "nav.body": "Corpo",
  "nav.more": "Altro",
  "nav.meals": "Piano",
  "nav.intervals": "intervals.icu",
  "nav.foods": "Alimenti",
  "nav.recipes": "Ricette",
  "nav.pantry": "Dispensa",
  "nav.checkin": "Check-in",
  "nav.progress": "Progressi",
  "nav.energy": "Energia",
  "nav.report": "Report",
  "nav.train": "Allenati",
  "nav.workout": "Sessione",
  "nav.week": "Settimana",
  "nav.log": "Registro",
  "nav.records": "Massimali",
  "nav.calendar": "Calendario",
  "nav.styleGuide": "Stile",
  "nav.settings": "Impostazioni",
  "nav.account": "Account",
  "nav.search": "Cerca",
  "state.retry": "Riprova",
  "nav.menu": "Menu laterale con le etichette",

  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "palette.vivid": "Accattivante",
  "palette.minimal": "Minimal",
  "palette.forest": "Foresta",


} as const;

export type MessageKey = keyof typeof it;

const en: Record<MessageKey, string> = {
  "skip": "Skip to content",
  "nav.label": "Main navigation",
  "nav.pages": "Pages of this section",
  "nav.today": "Today",
  "nav.food": "Food",
  "nav.shopping": "Shopping",
  "nav.body": "Body",
  "nav.more": "More",
  "nav.meals": "Plan",
  "nav.intervals": "intervals.icu",
  "nav.foods": "Foods",
  "nav.recipes": "Recipes",
  "nav.pantry": "Pantry",
  "nav.checkin": "Check-in",
  "nav.progress": "Progress",
  "nav.energy": "Energy",
  "nav.report": "Report",
  "nav.train": "Train",
  "nav.workout": "Session",
  "nav.week": "Week",
  "nav.log": "Log",
  "nav.records": "Records",
  "nav.calendar": "Calendar",
  "nav.styleGuide": "Style",
  "nav.settings": "Settings",
  "nav.account": "Account",
  "nav.search": "Search",
  "state.retry": "Try again",
  "nav.menu": "Side menu with labels",

  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "palette.vivid": "Vivid",
  "palette.minimal": "Minimal",
  "palette.forest": "Forest",


};

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { it, en };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Picks the first supported language from the browser list; Italian is the default. */
export function pickLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    const match = LOCALES.find((l) => l === base);
    if (match !== undefined) return match;
  }
  return "it";
}
