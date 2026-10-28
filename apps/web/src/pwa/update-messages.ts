import type { Catalog } from "../i18n/catalog";

/** Texts of the update button. They load with the button (after the first paint), not with the app. */
const it = {
  "update.check": "Controlla aggiornamenti",
  "update.checking": "Controllo…",
  "update.uptodate": "Sei aggiornato",
  "update.apply": "Aggiorna",
  "update.error": "Controllo non riuscito",
} as const;

const en: Record<keyof typeof it, string> = {
  "update.check": "Check for updates",
  "update.checking": "Checking…",
  "update.uptodate": "You are up to date",
  "update.apply": "Update",
  "update.error": "Check failed",
};

export const UPDATE_MESSAGES: Catalog<keyof typeof it> = { it, en };
