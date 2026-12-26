import type { Catalog } from "../../i18n/catalog";

/** Texts of the parts of Today that load after it (the recurring meals). */
const it = {
  "quick.eatAria": "Segna mangiato: {name}",
} as const;

type QuickKey = keyof typeof it;

const en: Record<QuickKey, string> = {
  "quick.eatAria": "Mark as eaten: {name}",
};

export const QUICK_MESSAGES: Catalog<QuickKey> = { it, en };
