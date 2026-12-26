import type { Catalog } from "../i18n/catalog";

/** Texts of the search-and-go screen. They load with the screen (lazy route), so the initial bundle does not carry them. */
const it = {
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
  "go.gestures": "Gesti e scorciatoie",
  "go.aiKey": "Chiave AI (Gemini)",
  "go.usdaKey": "Chiave USDA",
  "go.icuKey": "Chiave intervals.icu",
} as const;

export type GoKey = keyof typeof it;

const en: Record<GoKey, string> = {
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
  "go.gestures": "Gestures and shortcuts",
  "go.aiKey": "AI key (Gemini)",
  "go.usdaKey": "USDA key",
  "go.icuKey": "intervals.icu key",
};

export const GO_MESSAGES: Catalog<GoKey> = { it, en };
