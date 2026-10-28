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
  "nav.foods": "Alimenti",
  "nav.recipes": "Ricette",
  "nav.pantry": "Dispensa",
  "nav.checkin": "Check-in",
  "nav.progress": "Progressi",
  "nav.energy": "Energia",
  "nav.styleGuide": "Stile",
  "nav.settings": "Impostazioni",
  "nav.account": "Account",
  "nav.search": "Cerca",

  "settings.title": "Impostazioni",
  "settings.language": "Lingua",
  "settings.languageHint": "Si applica subito e resta salvata su questo dispositivo.",
  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "settings.palette": "Palette",
  "settings.paletteHint": "Cambia i colori dell'app. Si applica subito e resta salvata su questo dispositivo.",
  "palette.vivid": "Accattivante",
  "palette.minimal": "Minimal",
  "palette.forest": "Foresta",
  "settings.motion": "Movimento ridotto",
  "settings.motionBody": "Segue l'impostazione del tuo sistema operativo: nessun comando da toccare qui.",

  "go.title": "Vai a…",
  "go.placeholder": "Cerca una schermata o un'azione",
  "go.hint": "Frecce per scegliere, Invio per aprire, Esc per tornare indietro.",
  "go.empty": "Nessun risultato",
  "go.screens": "Schermate",
  "go.actions": "Azioni",
  "go.setPalette": "Palette",
  "go.setLanguage": "Lingua",
  "go.profile": "Profilo per l'energia",
  "go.restore": "Ripristina da un backup",
  "notFound.title": "Pagina non trovata",
  "notFound.back": "Torna a Oggi",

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
  "nav.foods": "Foods",
  "nav.recipes": "Recipes",
  "nav.pantry": "Pantry",
  "nav.checkin": "Check-in",
  "nav.progress": "Progress",
  "nav.energy": "Energy",
  "nav.styleGuide": "Style",
  "nav.settings": "Settings",
  "nav.account": "Account",
  "nav.search": "Search",

  "settings.title": "Settings",
  "settings.language": "Language",
  "settings.languageHint": "Applies immediately and stays saved on this device.",
  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "settings.palette": "Palette",
  "settings.paletteHint": "Changes the app's colours. Applies immediately and stays saved on this device.",
  "palette.vivid": "Vivid",
  "palette.minimal": "Minimal",
  "palette.forest": "Forest",
  "settings.motion": "Reduced motion",
  "settings.motionBody": "Follows your operating system setting: nothing to switch here.",

  "go.title": "Go to…",
  "go.placeholder": "Search a screen or an action",
  "go.hint": "Arrow keys to choose, Enter to open, Esc to go back.",
  "go.empty": "No results",
  "go.screens": "Screens",
  "go.actions": "Actions",
  "go.setPalette": "Palette",
  "go.setLanguage": "Language",
  "go.profile": "Profile for energy",
  "go.restore": "Restore from a backup",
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
