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
  | "more.style"
  | "more.search"
  | "more.groupData"
  | "more.groupSources"
  | "more.groupTools";

export const HOME_MESSAGES: Catalog<HomeKey> = {
  it: {
    "more.title": "Altro",
    "more.subtitle": "Preferenze, dati e strumenti.",
    "more.settings": "Lingua, palette e dati su questo dispositivo",
    "more.account": "Accesso e sincronizzazione tra dispositivi",
    "more.restore": "Ripristina o unisci un file di backup",
    "more.importTitle": "Importa da Engine",
    "more.import": "Porta in Sinew i dati di un backup del vecchio Engine",
    "more.intervals": "Attività, allenamenti pianificati e wellness da intervals.icu, in sola lettura",
    "more.lifestyleTitle": "Diario e benessere",
    "more.lifestyle": "Note, come stai e dolori muscolari",
    "more.style": "Componenti e colori dell'interfaccia",
    "more.search": "Vai a una schermata o a un'azione (Ctrl K)",
    "more.groupData": "Dispositivo e dati",
    "more.groupSources": "Fonti collegate",
    "more.groupTools": "Strumenti",
  },
  en: {
    "more.title": "More",
    "more.subtitle": "Preferences, data and tools.",
    "more.settings": "Language, palette and data on this device",
    "more.account": "Sign-in and sync across devices",
    "more.restore": "Restore or merge a backup file",
    "more.importTitle": "Import from Engine",
    "more.import": "Bring the data of an old Engine backup into Sinew",
    "more.intervals": "Activities, planned workouts and wellness from intervals.icu, read-only",
    "more.lifestyleTitle": "Journal and wellbeing",
    "more.lifestyle": "Notes, how you feel and muscle soreness",
    "more.style": "Interface components and colours",
    "more.search": "Go to a screen or an action (Ctrl K)",
    "more.groupData": "Device and data",
    "more.groupSources": "Connected sources",
    "more.groupTools": "Tools",
  },
};
