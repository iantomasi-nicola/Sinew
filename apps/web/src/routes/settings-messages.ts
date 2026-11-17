import type { Catalog } from "../i18n/catalog";

/** Texts of the settings screen. They load with the screen (lazy route), so the initial bundle does not carry them. */
const it = {
  "settings.title": "Impostazioni",
  "settings.subtitle": "Lingua, colori, chiavi e dati di questo dispositivo.",
  "settings.language": "Lingua",
  "settings.palette": "Palette",
  "settings.about": "Informazioni",
  "settings.version": "Versione {version} · build {commit} · {date}",
  "settings.appearanceHint": "Lingua e colori si applicano subito e restano su questo dispositivo. Il movimento ridotto segue il tuo sistema.",
} as const;

export type SettingsKey = keyof typeof it;

const en: Record<SettingsKey, string> = {
  "settings.title": "Settings",
  "settings.subtitle": "Language, colours, keys and data of this device.",
  "settings.language": "Language",
  "settings.palette": "Palette",
  "settings.about": "About",
  "settings.version": "Version {version} · build {commit} · {date}",
  "settings.appearanceHint": "Language and colours apply at once and stay on this device. Reduced motion follows your system.",
};

export const SETTINGS_MESSAGES: Catalog<SettingsKey> = { it, en };
