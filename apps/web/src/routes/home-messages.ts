import type { Catalog } from "../i18n/catalog";

/** Texts of Today and More: they load with those screens, not with the shell. */
export type HomeKey =
  | "today.title"
  | "today.diaryTitle"
  | "today.diaryBody"
  | "today.body"
  | "today.food"
  | "today.shopping"
  | "today.checkin"
  | "today.progress"
  | "today.energy"
  | "today.foods"
  | "today.recipes"
  | "today.pantry"
  | "today.list"
  | "more.title"
  | "more.subtitle"
  | "more.settings"
  | "more.account"
  | "more.restore"
  | "more.importTitle"
  | "more.import"
  | "more.intervals"
  | "more.style"
  | "more.search";

export const HOME_MESSAGES: Catalog<HomeKey> = {
  it: {
    "today.title": "Oggi",
    "today.diaryTitle": "Il diario di oggi arriva con il piano pasti.",
    "today.diaryBody": "Pasti, allenamenti e check-in del giorno compariranno qui; intanto ogni area è a un tocco.",
    "today.body": "Corpo",
    "today.food": "Cibo",
    "today.shopping": "Spesa",
    "today.checkin": "Registra il peso e la composizione di oggi",
    "today.progress": "Andamento di peso e alimentazione",
    "today.energy": "Fabbisogno a riposo, osservato e obiettivo",
    "today.foods": "Il tuo archivio di alimenti e Open Food Facts",
    "today.recipes": "Ricette con ingredienti, porzioni e totali",
    "today.pantry": "Cosa c'è in casa e cosa manca per il piano",
    "today.list": "Cosa comprare per i prossimi giorni",
    "more.title": "Altro",
    "more.subtitle": "Preferenze, dati e strumenti.",
    "more.settings": "Lingua, palette e dati su questo dispositivo",
    "more.account": "Accesso e sincronizzazione tra dispositivi",
    "more.restore": "Ripristina o unisci un file di backup",
    "more.importTitle": "Importa da Engine",
    "more.import": "Porta in Sinew i dati di un backup del vecchio Engine",
    "more.intervals": "Attività, allenamenti pianificati e wellness da intervals.icu, in sola lettura",
    "more.style": "Componenti e colori dell'interfaccia",
    "more.search": "Vai a una schermata o a un'azione (Ctrl K)",
  },
  en: {
    "today.title": "Today",
    "today.diaryTitle": "Today's diary comes with the meal plan.",
    "today.diaryBody": "The day's meals, workouts and check-ins will appear here; meanwhile every area is one tap away.",
    "today.body": "Body",
    "today.food": "Food",
    "today.shopping": "Shopping",
    "today.checkin": "Log today's weight and composition",
    "today.progress": "How weight and intake are moving",
    "today.energy": "Resting and observed need, and the goal",
    "today.foods": "Your food archive and Open Food Facts",
    "today.recipes": "Recipes with ingredients, servings and totals",
    "today.pantry": "What is at home and what the plan is missing",
    "today.list": "What to buy for the next days",
    "more.title": "More",
    "more.subtitle": "Preferences, data and tools.",
    "more.settings": "Language, palette and data on this device",
    "more.account": "Sign-in and sync across devices",
    "more.restore": "Restore or merge a backup file",
    "more.importTitle": "Import from Engine",
    "more.import": "Bring the data of an old Engine backup into Sinew",
    "more.intervals": "Activities, planned workouts and wellness from intervals.icu, read-only",
    "more.style": "Interface components and colours",
    "more.search": "Go to a screen or an action (Ctrl K)",
  },
};
