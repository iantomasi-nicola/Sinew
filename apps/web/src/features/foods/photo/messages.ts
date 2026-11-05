import type { Catalog } from "../../../i18n/catalog";

/** Texts of the Nutri-Score badge and of the product photos. They load with the screens that use them. */
const it = {
  "nutri.label": "Nutri-Score {grade}",
  "nutri.dated": "Nutri-Score {grade}, letto prima delle tue modifiche",
  "nutri.title": "Nutri-Score",
  "nutri.fromOff": "Lettera letta da Open Food Facts.",
  "nutri.fromUser": "Lettera inserita da te.",
  "nutri.datedNote": "Datata: i valori sono stati modificati dopo la lettura della lettera, che potrebbe non valere più.",

  "photo.title": "Foto del prodotto",
  "photo.none": "Nessuna foto",
  "photo.invite": "Aggiungine una: serve a riconoscere l'alimento nelle liste.",
  "photo.willSave": "Nuova foto: si salva insieme all'alimento.",
  "photo.willRemove": "La foto verrà tolta quando salvi.",
  "photo.removeShort": "Togli",
  "photo.alt": "Foto di {name}",
  "photo.off": "Foto: Open Food Facts contributors, licenza CC BY-SA 3.0.",
  "photo.offLink": "Pagina del prodotto",
  "photo.own": "La tua foto, una miniatura (256 KB al massimo) nel tuo spazio privato.",
  "photo.pickNew": "Aggiungi foto",
  "photo.pickAgain": "Cambia foto",
  "photo.remove": "Togli la foto",
  "photo.unreadable": "Non riesco a leggere questa immagine. Prova con un'altra foto.",
  "photo.tooBig": "Non riesco a ridurre questa foto sotto i 256 KB. Prova con un'altra.",
  "photo.pending": "{n} foto in attesa di essere inviate al cloud: partiranno appena c'è connessione.",
  "preview.ignoredLetter": "Open Food Facts ha mandato una lettera Nutri-Score non valida: l'ho ignorata.",
  "preview.ignoredPhoto": "Open Food Facts ha mandato un indirizzo di foto non valido: l'ho ignorato.",
  "photo.rejected": "Il cloud non ha accettato una foto (troppo grande o formato non valido): resta solo su questo dispositivo.",
} as const;

const en: Record<keyof typeof it, string> = {
  "nutri.label": "Nutri-Score {grade}",
  "nutri.dated": "Nutri-Score {grade}, read before your edits",
  "nutri.title": "Nutri-Score",
  "nutri.fromOff": "Letter read from Open Food Facts.",
  "nutri.fromUser": "Letter entered by you.",
  "nutri.datedNote": "Dated: the values were edited after the letter was read, so it may no longer apply.",

  "photo.title": "Product photo",
  "photo.none": "No photo",
  "photo.invite": "Add one: it helps you recognise the food in lists.",
  "photo.willSave": "New photo: it is saved with the food.",
  "photo.willRemove": "The photo will be removed when you save.",
  "photo.removeShort": "Remove",
  "photo.alt": "Photo of {name}",
  "photo.off": "Photo: Open Food Facts contributors, CC BY-SA 3.0 licence.",
  "photo.offLink": "Product page",
  "photo.own": "Your own photo, a thumbnail (256 KB at most) in your private space.",
  "photo.pickNew": "Add photo",
  "photo.pickAgain": "Change photo",
  "photo.remove": "Remove the photo",
  "photo.unreadable": "I cannot read this image. Try another photo.",
  "photo.tooBig": "I cannot shrink this photo under 256 KB. Try another one.",
  "photo.pending": "{n} photo(s) waiting to be sent to the cloud: they will go as soon as you are online.",
  "preview.ignoredLetter": "Open Food Facts sent an invalid Nutri-Score letter: I ignored it.",
  "preview.ignoredPhoto": "Open Food Facts sent an invalid photo address: I ignored it.",
  "photo.rejected": "The cloud did not accept a photo (too big or invalid format): it stays on this device only.",
};

export const PHOTO_MESSAGES: Catalog<keyof typeof it> = { it, en };
export type PhotoKey = keyof typeof it;
