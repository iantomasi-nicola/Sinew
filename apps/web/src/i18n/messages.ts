export const LOCALES = ["it", "en"] as const;
export type Locale = (typeof LOCALES)[number];

const it = {
  "skip": "Vai al contenuto",
  "nav.label": "Navigazione principale",
  "nav.today": "Oggi",
  "nav.styleGuide": "Stile",
  "nav.settings": "Impostazioni",
  "nav.search": "Cerca",

  "today.title": "Oggi",
  "today.emptyTitle": "Ancora niente da mostrare",
  "today.emptyBody": "Pasti, allenamenti e check-in compariranno qui con le prossime versioni.",
  "today.openStyle": "Guarda lo stile",

  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "palette.vivid": "Accattivante",
  "palette.minimal": "Minimal",
  "palette.forest": "Foresta",

  "notFound.title": "Pagina non trovata",
  "notFound.back": "Torna a Oggi",

} as const;

export type MessageKey = keyof typeof it;

const en: Record<MessageKey, string> = {
  "skip": "Skip to content",
  "nav.label": "Main navigation",
  "nav.today": "Today",
  "nav.styleGuide": "Style",
  "nav.settings": "Settings",
  "nav.search": "Search",

  "today.title": "Today",
  "today.emptyTitle": "Nothing to show yet",
  "today.emptyBody": "Meals, workouts and check-ins will appear here in upcoming versions.",
  "today.openStyle": "See the style",

  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "palette.vivid": "Vivid",
  "palette.minimal": "Minimal",
  "palette.forest": "Forest",

  "notFound.title": "Page not found",
  "notFound.back": "Back to Today",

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
