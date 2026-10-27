export const LOCALES = ["it", "en"] as const;
export type Locale = (typeof LOCALES)[number];

const it = {
  "home.title": "Sinew",
  "home.tagline": "Nutrizione, allenamento e composizione corporea in un solo posto.",
  "home.status": "Fondamenta pronte. Le funzioni arrivano con le prossime versioni.",
  "notFound.title": "Pagina non trovata",
  "notFound.back": "Torna alla home",
} as const;

export type MessageKey = keyof typeof it;

const en: Record<MessageKey, string> = {
  "home.title": "Sinew",
  "home.tagline": "Nutrition, training and body composition in one place.",
  "home.status": "Foundations ready. Features arrive in the next versions.",
  "notFound.title": "Page not found",
  "notFound.back": "Back to home",
};

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { it, en };

/** Picks the first supported language from the browser list; Italian is the default. */
export function pickLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    const match = LOCALES.find((l) => l === base);
    if (match !== undefined) return match;
  }
  return "it";
}
