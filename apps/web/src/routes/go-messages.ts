import type { Catalog } from "../i18n/catalog";

/** Texts of the search-and-go screen. They load with the screen (lazy route), so the initial bundle does not carry them. */
const it = {
  "go.title": "Vai a…",
  "go.placeholder": "Cerca una schermata, un'azione, un alimento o una ricetta",
  "go.hint": "Frecce per scegliere, Invio per aprire, Esc per tornare indietro. Ctrl K e Invio riaprono l'ultima scelta.",
  "go.recent": "Scelti di recente",
  "go.quick": "Fai subito",
  "go.foods": "Alimenti",
  "go.recipes": "Ricette",
  "go.addShopping": "Aggiungi alla spesa",
  "go.eatOther": "Ho mangiato altro",
  "go.weighIn": "Registra il peso e il check-in",
  "go.logWorkout": "Registra una seduta già fatta",
  "go.scan": "Scansiona un prodotto",
  "go.supplementsToday": "Integratori di oggi",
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
  "go.icuConflicts": "Conflitti con intervals.icu ({count})",
  "go.icuGone": "Sessioni sparite da intervals.icu ({count})",
} as const;

export type GoKey = keyof typeof it;

const en: Record<GoKey, string> = {
  "go.title": "Go to…",
  "go.placeholder": "Search a screen, an action, a food or a recipe",
  "go.hint": "Arrow keys to choose, Enter to open, Esc to go back. To start again from what you chose last time: Ctrl K, Enter.",
  "go.recent": "Chosen recently",
  "go.quick": "Do it now",
  "go.foods": "Foods",
  "go.recipes": "Recipes",
  "go.addShopping": "Add to the shopping list",
  "go.eatOther": "I ate something else",
  "go.weighIn": "Log the weight and check-in",
  "go.logWorkout": "Log a workout already done",
  "go.scan": "Scan a product",
  "go.supplementsToday": "Today's supplements",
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
  "go.icuConflicts": "Conflicts with intervals.icu ({count})",
  "go.icuGone": "Sessions gone from intervals.icu ({count})",
};

export const GO_MESSAGES: Catalog<GoKey> = { it, en };
