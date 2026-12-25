import type { Catalog } from "../i18n/catalog";

/** Texts of Today and More: they load with those screens, not with the shell. */
export type HomeKey =
  | "more.title"
  | "more.subtitle"
  | "more.settings"
  | "more.account"
  | "more.restore"
  | "more.importTitle"
  | "more.import"
  | "more.intervals"
  | "more.lifestyle"
  | "more.lifestyleTitle"
  | "more.assistantTitle"
  | "more.assistant"
  | "more.style"
  | "more.search"
  | "more.groupData"
  | "more.groupSources"
  | "more.groupTools"
  | "more.groupApp"
  | "more.updatesTitle"
  | "more.updates"
  | "more.groupNutrition"
  | "more.spendingTitle"
  | "more.spending"
  | "more.microsTitle"
  | "more.micros"
  | "more.fuelingTitle"
  | "more.fueling"
  | "more.optimizeTitle"
  | "more.optimize"
  | "more.evidenceTitle"
  | "more.evidence"
  | "more.remindersTitle"
  | "more.reminders";

export const HOME_MESSAGES: Catalog<HomeKey> = {
  it: {
    "more.title": "Altro",
    "more.subtitle": "Preferenze, dati e strumenti.",
    "more.settings": "Lingua, palette e dati su questo dispositivo",
    "more.account": "Accesso e sincronizzazione tra dispositivi",
    "more.restore": "Ripristina o unisci un file di backup",
    "more.importTitle": "Importa da Engine",
    "more.import": "Porta in Sinew i dati di un backup del vecchio Engine",
    "more.intervals": "Attività, allenamenti pianificati e wellness da intervals.icu; si scrive solo con la tua conferma",
    "more.lifestyleTitle": "Diario e benessere",
    "more.lifestyle": "Note, come stai e dolori muscolari",
    "more.assistantTitle": "Assistente",
    "more.assistant": "Domande sui tuoi dati con la tua chiave AI",
    "more.style": "Componenti e colori dell'interfaccia",
    "more.search": "Vai a una schermata o a un'azione (Ctrl K)",
    "more.groupData": "Dispositivo e dati",
    "more.groupSources": "Fonti collegate",
    "more.groupTools": "Strumenti",
    "more.groupApp": "Applicazione",
    "more.updatesTitle": "Aggiornamenti",
    "more.updates": "Controlla se c'è una nuova versione e installala",
    "more.groupNutrition": "Nutrizione",
    "more.spendingTitle": "Spese",
    "more.spending": "Quanto paghi per il cibo, il budget e i prezzi",
    "more.microsTitle": "Vitamine e minerali",
    "more.micros": "Quanto coprono i pasti registrati",
    "more.fuelingTitle": "Prima e durante lo sforzo",
    "more.fueling": "Carboidrati, liquidi e sodio per allenamenti e gare",
    "more.optimizeTitle": "Ottimizza i pasti",
    "more.optimize": "Proposte dentro i tuoi limiti, con il costo",
    "more.evidenceTitle": "Integratori e prove",
    "more.evidence": "I cinque con buone prove e le dosi per il tuo peso",
    "more.remindersTitle": "Promemoria",
    "more.reminders": "Integratori e check-in, su questo dispositivo",
  },
  en: {
    "more.title": "More",
    "more.subtitle": "Preferences, data and tools.",
    "more.settings": "Language, palette and data on this device",
    "more.account": "Sign-in and sync across devices",
    "more.restore": "Restore or merge a backup file",
    "more.importTitle": "Import from Engine",
    "more.import": "Bring the data of an old Engine backup into Sinew",
    "more.intervals": "Activities, planned workouts and wellness from intervals.icu; written to only with your confirmation",
    "more.lifestyleTitle": "Journal and wellbeing",
    "more.lifestyle": "Notes, how you feel and muscle soreness",
    "more.assistantTitle": "Assistant",
    "more.assistant": "Questions about your data with your own AI key",
    "more.style": "Interface components and colours",
    "more.search": "Go to a screen or an action (Ctrl K)",
    "more.groupData": "Device and data",
    "more.groupSources": "Connected sources",
    "more.groupTools": "Tools",
    "more.groupApp": "Application",
    "more.updatesTitle": "Updates",
    "more.updates": "Check for a new version and install it",
    "more.groupNutrition": "Nutrition",
    "more.spendingTitle": "Spending",
    "more.spending": "What you pay for food, the budget and the prices",
    "more.microsTitle": "Vitamins and minerals",
    "more.micros": "How much your logged meals cover",
    "more.fuelingTitle": "Before and during effort",
    "more.fueling": "Carbohydrate, fluids and sodium for workouts and races",
    "more.optimizeTitle": "Optimise meals",
    "more.optimize": "Proposals within your limits, with their cost",
    "more.evidenceTitle": "Supplements, the evidence",
    "more.evidence": "The five with good evidence and the doses for your weight",
    "more.remindersTitle": "Reminders",
    "more.reminders": "Supplements and check-in, on this device",
  },
};
