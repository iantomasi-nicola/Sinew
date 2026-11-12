import type { Catalog } from "../i18n/catalog";

/** Texts of the two «nothing to show here» screens of the shell: an address that does not exist and a screen that could not open. They load with those screens. */
const it = {
  "notFound.title": "Pagina non trovata",
  "notFound.what": "Qui non c'è nulla",
  "notFound.body": "Questo indirizzo non esiste, o la schermata è stata spostata. I tuoi dati non sono cambiati.",
  "notFound.back": "Torna a Oggi",
  "failed.title": "Non riesco ad aprire questa schermata",
  "failed.what": "I tuoi dati sono al sicuro",
  "failed.body": "Di solito succede quando la connessione cade mentre l'app scarica la schermata. Sono su questo dispositivo: riprova tra un momento.",
  "failed.retry": "Riprova",
  "failed.home": "Torna a Oggi",
} as const;

export type RouteKey = keyof typeof it;

const en: Record<RouteKey, string> = {
  "notFound.title": "Page not found",
  "notFound.what": "Nothing here",
  "notFound.body": "This address does not exist, or the screen has moved. Your data has not changed.",
  "notFound.back": "Back to Today",
  "failed.title": "This screen could not open",
  "failed.what": "Your data is safe",
  "failed.body": "This usually happens when the connection drops while the app downloads the screen. It is on this device: try again in a moment.",
  "failed.retry": "Try again",
  "failed.home": "Back to Today",
};

export const ROUTE_MESSAGES: Catalog<RouteKey> = { it, en };
