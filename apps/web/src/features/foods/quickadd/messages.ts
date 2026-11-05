import type { Catalog } from "../../../i18n/catalog";

/** Texts of the quick-add buttons. They load with the screens that show them, not with the app. */
const it = {
  "quick.title": "Aggiungi alimento",
  "quick.scan": "Scansiona codice",
  "quick.type": "Scrivi il codice",
  "quick.photo": "Foto con AI",
  "quick.describe": "Descrivi con AI",
  "quick.off": "Open Food Facts",
  "quick.manual": "Manuale",
  "quick.typeField": "Codice a barre (EAN o UPC)",
  "quick.typeHint": "8, 12, 13 o 14 cifre. Gli zeri iniziali contano.",
  "quick.typeGo": "Cerca",
  "quick.describeField": "Descrivi l'alimento",
  "quick.describeHint": "Per esempio «yogurt greco 0% da 170 g». Solo questo testo va all'AI, e solo dopo la tua conferma nel foglio che si apre.",
  "quick.describeGo": "Compila con AI",
} as const;

const en: Record<keyof typeof it, string> = {
  "quick.title": "Add a food",
  "quick.scan": "Scan a code",
  "quick.type": "Type the code",
  "quick.photo": "Photo with AI",
  "quick.describe": "Describe with AI",
  "quick.off": "Open Food Facts",
  "quick.manual": "Manual",
  "quick.typeField": "Barcode (EAN or UPC)",
  "quick.typeHint": "8, 12, 13 or 14 digits. Leading zeros count.",
  "quick.typeGo": "Search",
  "quick.describeField": "Describe the food",
  "quick.describeHint": "For example “Greek yogurt 0% 170 g”. Only this text goes to the AI, and only after you confirm in the sheet that opens.",
  "quick.describeGo": "Fill in with AI",
};

export const QUICK_MESSAGES: Catalog<keyof typeof it> = { it, en };
