import type { AiError } from "@sinew/data";
import type { Catalog } from "../../i18n/catalog";

/** Texts of the AI keys and of the AI errors. They load with the screens that use them. */
const it = {
  "keys.title": "Chiavi AI",
  "keys.lead": "Servono per leggere le foto di etichette e confezioni, per compilare gli alimenti e per stimare i valori che non si vedono. Sinew usa la tua chiave personale: i costi e i limiti sono quelli del tuo account del servizio.",
  "keys.privacy": "La chiave resta solo su questo dispositivo: non va in git, in backup, nella sincronizzazione né in nessun log. Su un altro dispositivo va inserita di nuovo.",
  "keys.gemini": "Chiave Gemini (Google AI Studio)",
  "keys.geminiHint": "Si ottiene gratis con un account Google. Le foto vengono inviate a Google solo quando premi «Foto» e non vengono salvate; con «Compila con AI» vanno solo nome, note e valori già inseriti.",
  "keys.getKey": "Ottieni una chiave",
  "keys.field": "Chiave",
  "keys.save": "Salva la chiave",
  "keys.cancel": "Annulla",
  "keys.dismiss": "Chiudi",
  "keys.saved": "Chiave salvata su questo dispositivo.",
  "keys.invalid": "Questa non sembra una chiave: controlla di averla copiata per intero, senza spazi.",
  "keys.current": "Chiave salvata",
  "keys.none": "Nessuna chiave salvata.",
  "keys.replace": "Sostituisci",
  "keys.delete": "Elimina",
  "keys.deleted": "Chiave eliminata da questo dispositivo.",
  "keys.test": "Prova connessione",
  "keys.testing": "Provo…",
  "keys.testOk": "Funziona: il servizio accetta la chiave.",
  "keys.loadFailed": "Non riesco a leggere le chiavi di questo dispositivo.",
  "keys.saveFailed": "Non riesco a salvare la chiave su questo dispositivo.",

  "error.no-service": "Per leggere le foto serve una chiave AI.",
  "error.auth": "Il servizio AI rifiuta la chiave: controllala in Impostazioni.",
  "error.rate-limited": "Il servizio AI ha finito la quota per ora: riprova più tardi.",
  "error.server": "Il servizio AI ha un problema in questo momento: riprova tra poco.",
  "error.http": "Il servizio AI ha rifiutato la richiesta.",
  "error.network": "Non riesco a raggiungere il servizio AI: sei offline?",
  "error.timeout": "Il servizio AI ci ha messo troppo a rispondere.",
  "error.aborted": "Interrotto.",
  "error.empty": "Il servizio AI non ha risposto con niente di leggibile.",
  "error.too-long": "La risposta del servizio AI è troppo lunga per essere letta.",
  "error.invalid-json": "La risposta del servizio AI non è leggibile.",
  "error.invalid-shape": "La risposta del servizio AI non contiene i dati richiesti.",
  "error.missing-value": "La risposta del servizio AI è incompleta.",
  "error.out-of-range": "Il servizio AI ha dato un valore impossibile: non l'ho usato.",
} as const;

const en: Record<keyof typeof it, string> = {
  "keys.title": "AI keys",
  "keys.lead": "They are used to read photos of labels and packs, to fill in foods and to estimate the values that are not visible. Sinew uses your own key: costs and limits are those of your account with the service.",
  "keys.privacy": "The key stays on this device only: it never goes to git, a backup, sync or any log. On another device you enter it again.",
  "keys.gemini": "Gemini key (Google AI Studio)",
  "keys.geminiHint": "It is free with a Google account. Photos are sent to Google only when you press «Photo» and are not stored; with «Fill in with AI» only the name, notes and values already entered go out.",
  "keys.getKey": "Get a key",
  "keys.field": "Key",
  "keys.save": "Save the key",
  "keys.cancel": "Cancel",
  "keys.dismiss": "Close",
  "keys.saved": "Key saved on this device.",
  "keys.invalid": "This does not look like a key: check that you copied all of it, with no spaces.",
  "keys.current": "Saved key",
  "keys.none": "No key saved.",
  "keys.replace": "Replace",
  "keys.delete": "Delete",
  "keys.deleted": "Key deleted from this device.",
  "keys.test": "Test connection",
  "keys.testing": "Testing…",
  "keys.testOk": "It works: the service accepts the key.",
  "keys.loadFailed": "I cannot read the keys of this device.",
  "keys.saveFailed": "I cannot save the key on this device.",

  "error.no-service": "Reading photos needs an AI key.",
  "error.auth": "The AI service refuses the key: check it in Settings.",
  "error.rate-limited": "The AI service is out of quota for now: try again later.",
  "error.server": "The AI service has a problem right now: try again shortly.",
  "error.http": "The AI service refused the request.",
  "error.network": "I cannot reach the AI service: are you offline?",
  "error.timeout": "The AI service took too long to answer.",
  "error.aborted": "Stopped.",
  "error.empty": "The AI service answered with nothing readable.",
  "error.too-long": "The answer of the AI service is too long to read.",
  "error.invalid-json": "The answer of the AI service is not readable.",
  "error.invalid-shape": "The answer of the AI service does not hold the data asked for.",
  "error.missing-value": "The answer of the AI service is incomplete.",
  "error.out-of-range": "The AI service gave an impossible value: I did not use it.",
};

export const AI_MESSAGES: Catalog<keyof typeof it> = { it, en };
export type AiKey = keyof typeof it;

/** The error as one readable line (the provider's own text is never shown). */
export function aiErrorKey(error: AiError): AiKey {
  return `error.${error.kind}`;
}
