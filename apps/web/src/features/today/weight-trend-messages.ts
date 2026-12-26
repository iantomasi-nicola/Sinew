import type { Catalog } from "../../i18n/catalog";

/** Texts of the trend on the weight card. They load with the trend (a chunk of its own), not with Today. */
const it = {
  "chartLabel": "Peso, ultimi 30 giorni: media a 7 giorni da {from} a {to} kg",
  "chartDay": "Giorno",
  "chartAverage": "Media 7 giorni (kg)",
  "chartRaw": "Pesata (kg)",
  "chartMissing": "–",
  "chartEmpty": "Nessuna pesata da disegnare",
  "chartLoading": "Caricamento dell'andamento",
} as const;

type TrendKey = keyof typeof it;

const en: Record<TrendKey, string> = {
  "chartLabel": "Weight, last 30 days: 7-day average from {from} to {to} kg",
  "chartDay": "Day",
  "chartAverage": "7-day average (kg)",
  "chartRaw": "Weigh-in (kg)",
  "chartMissing": "–",
  "chartEmpty": "No weigh-ins to draw",
  "chartLoading": "Loading the trend",
};

export const WEIGHT_TREND_MESSAGES: Catalog<TrendKey> = { it, en };
