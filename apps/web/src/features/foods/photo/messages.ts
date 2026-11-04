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
  "photo.alt": "Foto di {name}",
  "photo.off": "Foto: Open Food Facts contributors, licenza CC BY-SA 3.0.",
  "photo.offLink": "Pagina del prodotto",
  "photo.own": "La tua foto, conservata nel tuo spazio privato.",
  "photo.pickNew": "Scatta o scegli una foto",
  "photo.pickAgain": "Cambia foto",
  "photo.remove": "Togli la foto",
  "photo.hint": "Resta una miniatura (al massimo 256 KB) nel tuo spazio privato. Le foto che fai leggere all'AI non vengono salvate.",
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
  "photo.alt": "Photo of {name}",
  "photo.off": "Photo: Open Food Facts contributors, CC BY-SA 3.0 licence.",
  "photo.offLink": "Product page",
  "photo.own": "Your own photo, kept in your private space.",
  "photo.pickNew": "Take or choose a photo",
  "photo.pickAgain": "Change photo",
  "photo.remove": "Remove the photo",
  "photo.hint": "A thumbnail (256 KB at most) stays in your private space. Photos you have the AI read are never saved.",
  "photo.unreadable": "I cannot read this image. Try another photo.",
  "photo.tooBig": "I cannot shrink this photo under 256 KB. Try another one.",
  "photo.pending": "{n} photo(s) waiting to be sent to the cloud: they will go as soon as you are online.",
  "preview.ignoredLetter": "Open Food Facts sent an invalid Nutri-Score letter: I ignored it.",
  "preview.ignoredPhoto": "Open Food Facts sent an invalid photo address: I ignored it.",
  "photo.rejected": "The cloud did not accept a photo (too big or invalid format): it stays on this device only.",
};

export const PHOTO_MESSAGES: Catalog<keyof typeof it> = { it, en };
export type PhotoKey = keyof typeof it;
