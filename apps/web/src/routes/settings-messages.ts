import type { Catalog } from "../i18n/catalog";

/** Texts of the settings screen. They load with the screen (lazy route), so the initial bundle does not carry them. */
const it = {
  "settings.title": "Impostazioni",
  "settings.language": "Lingua",
  "settings.languageHint": "Si applica subito e resta salvata su questo dispositivo.",
  "settings.palette": "Palette",
  "settings.paletteHint": "Cambia i colori dell'app. Si applica subito e resta salvata su questo dispositivo.",
  "settings.motion": "Movimento ridotto",
  "settings.about": "Informazioni",
  "settings.version": "Versione {version} · build {commit} · {date}",
  "settings.motionBody": "Segue l'impostazione del tuo sistema operativo: nessun comando da toccare qui.",
} as const;

export type SettingsKey = keyof typeof it;

const en: Record<SettingsKey, string> = {
  "settings.title": "Settings",
  "settings.language": "Language",
  "settings.languageHint": "Applies immediately and stays saved on this device.",
  "settings.palette": "Palette",
  "settings.paletteHint": "Changes the app's colours. Applies immediately and stays saved on this device.",
  "settings.motion": "Reduced motion",
  "settings.about": "About",
  "settings.version": "Version {version} · build {commit} · {date}",
  "settings.motionBody": "Follows your operating system setting: nothing to switch here.",
};

export const SETTINGS_MESSAGES: Catalog<SettingsKey> = { it, en };
