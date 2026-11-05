import type { Catalog } from "../i18n/catalog";

/** Texts of the settings screen. They load with the screen (lazy route), so the initial bundle does not carry them. */
const it = {
  "settings.title": "Impostazioni",
  "settings.subtitle": "Lingua, colori, chiavi e dati di questo dispositivo.",
  "settings.language": "Lingua",
  "settings.languageHint": "Si applica subito e resta salvata su questo dispositivo.",
  "settings.palette": "Palette",
  "settings.paletteHint": "Cambia i colori dell'app. Si applica subito e resta salvata su questo dispositivo.",
  "settings.about": "Informazioni",
  "settings.version": "Versione {version} · build {commit} · {date}",
  "settings.motionBody": "Movimento ridotto: segue l'impostazione del tuo sistema operativo, nessun comando da toccare.",
} as const;

export type SettingsKey = keyof typeof it;

const en: Record<SettingsKey, string> = {
  "settings.title": "Settings",
  "settings.subtitle": "Language, colours, keys and data of this device.",
  "settings.language": "Language",
  "settings.languageHint": "Applies immediately and stays saved on this device.",
  "settings.palette": "Palette",
  "settings.paletteHint": "Changes the app's colours. Applies immediately and stays saved on this device.",
  "settings.about": "About",
  "settings.version": "Version {version} · build {commit} · {date}",
  "settings.motionBody": "Reduced motion: follows your operating system setting, nothing to switch.",
};

export const SETTINGS_MESSAGES: Catalog<SettingsKey> = { it, en };
