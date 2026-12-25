import type { Catalog } from "../../i18n/catalog";

/** Texts of the parts of Today that load after it (typing the weight, the recurring meals). */
const it = {
  "quick.weight": "Peso di oggi (kg)",
  "quick.eatAria": "Segna mangiato: {name}",
} as const;

type QuickKey = keyof typeof it;

const en: Record<QuickKey, string> = {
  "quick.weight": "Today's weight (kg)",
  "quick.eatAria": "Mark as eaten: {name}",
};

export const QUICK_MESSAGES: Catalog<QuickKey> = { it, en };
