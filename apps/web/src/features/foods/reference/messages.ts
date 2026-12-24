import type { Catalog } from "../../../i18n/catalog";

/** Texts about the reference database (USDA FoodData Central): where a value comes from, and why a lookup failed. They load with the screens that show them. */
const it = {
  "ref.provider": "USDA FoodData Central",
  "ref.type.Foundation": "analisi di laboratorio",
  "ref.type.SR Legacy": "tabella di riferimento",
  "ref.line": "{provider} · {type} · «{name}» · fdcId {id}",
  "ref.open": "Apri la scheda su FoodData Central",
  "ref.generic": "Sono valori generici per 100 g di questo tipo di alimento, non del tuo prodotto. Se la confezione ha un'etichetta, vale l'etichetta (o Open Food Facts).",
  "ref.accessed": "Letto il {date}.",
  "ref.derived.salt-from-sodium": "Il sale è calcolato dal sodio della scheda (sodio × 2,5).",
  "ref.derived.carbs-net-of-fibre": "I carboidrati sono senza la fibra, come sulle etichette europee (la scheda li dà con la fibra).",
  "ref.derived.carbs-may-include-fibre": "La scheda non dà la fibra: i carboidrati potrebbero comprenderla.",
  "ref.derived.kcal-from-kj": "Le kcal sono calcolate dai kJ della scheda (kJ ÷ 4,184).",
  "ref.derived.kcal-atwater": "Le kcal sono l'energia calcolata con i fattori Atwater della scheda.",

  "ref.error.rate-limited": "USDA ha raggiunto il limite di richieste: riprova più tardi.",
  "ref.error.rate-limited.demo": "Il limite della chiave condivisa di prova (DEMO_KEY: 30 richieste all'ora, 50 al giorno) è finito. Inserisci la tua chiave gratuita in Impostazioni › Chiavi.",
  "ref.error.auth": "USDA rifiuta la tua chiave: controllala in Impostazioni › Chiavi.",
  "ref.error.auth.demo": "USDA rifiuta la chiave di prova: inserisci la tua chiave gratuita in Impostazioni › Chiavi.",
  "ref.error.server": "USDA ha un problema in questo momento: riprova tra poco.",
  "ref.error.offline": "Sei offline: USDA ha bisogno della connessione.",
  "ref.error.network": "La richiesta a USDA è stata bloccata o non è arrivata (estensioni, filtri o rete): prova a disattivare i blocchi, oppure apri https://api.nal.usda.gov nel browser.",
  "ref.error.timeout": "USDA ci ha messo troppo a rispondere.",
  "ref.error.aborted": "Interrotto.",
  "ref.error.invalid": "USDA ha risposto in un formato che non capisco.",
} as const;

const en: Record<keyof typeof it, string> = {
  "ref.provider": "USDA FoodData Central",
  "ref.type.Foundation": "laboratory analysis",
  "ref.type.SR Legacy": "reference table",
  "ref.line": "{provider} · {type} · «{name}» · fdcId {id}",
  "ref.open": "Open the record on FoodData Central",
  "ref.generic": "These are generic values per 100 g of this kind of food, not of your product. If the pack has a label, the label (or Open Food Facts) wins.",
  "ref.accessed": "Read on {date}.",
  "ref.derived.salt-from-sodium": "Salt is worked out from the record's sodium (sodium × 2.5).",
  "ref.derived.carbs-net-of-fibre": "Carbohydrates are without fibre, as on European labels (the record includes it).",
  "ref.derived.carbs-may-include-fibre": "The record gives no fibre: the carbohydrates may include it.",
  "ref.derived.kcal-from-kj": "Energy is worked out from the record's kJ (kJ ÷ 4.184).",
  "ref.derived.kcal-atwater": "Energy is the one worked out with the record's Atwater factors.",

  "ref.error.rate-limited": "USDA has reached its request limit: try again later.",
  "ref.error.rate-limited.demo": "The limit of the shared trial key (DEMO_KEY: 30 requests an hour, 50 a day) has run out. Enter your own free key in Settings › Keys.",
  "ref.error.auth": "USDA refuses your key: check it in Settings › Keys.",
  "ref.error.auth.demo": "USDA refuses the trial key: enter your own free key in Settings › Keys.",
  "ref.error.server": "USDA has a problem right now: try again shortly.",
  "ref.error.offline": "You are offline: USDA needs a connection.",
  "ref.error.network": "The request to USDA was blocked or did not arrive (extensions, filters or network): try turning blockers off, or open https://api.nal.usda.gov in the browser.",
  "ref.error.timeout": "USDA took too long to answer.",
  "ref.error.aborted": "Stopped.",
  "ref.error.invalid": "USDA answered in a format I do not understand.",
};

export const REFERENCE_MESSAGES: Catalog<keyof typeof it> = { it, en };
export type ReferenceKey = keyof typeof it;
