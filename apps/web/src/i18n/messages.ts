export const LOCALES = ["it", "en"] as const;
export type Locale = (typeof LOCALES)[number];

const it = {
  "app.name": "Sinew",
  "skip": "Vai al contenuto",
  "nav.label": "Navigazione principale",
  "nav.today": "Oggi",
  "nav.styleGuide": "Stile",
  "nav.settings": "Impostazioni",

  "today.title": "Oggi",
  "today.emptyTitle": "Ancora niente da mostrare",
  "today.emptyBody": "Pasti, allenamenti e check-in compariranno qui con le prossime versioni.",
  "today.openStyle": "Guarda lo stile",

  "settings.title": "Impostazioni",
  "settings.language": "Lingua",
  "settings.languageHint": "Si applica subito e resta salvata su questo dispositivo.",
  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "settings.palette": "Palette",
  "settings.paletteHint": "Cambia i colori dell'app. Si applica subito e resta salvata su questo dispositivo.",
  "palette.vivid": "Accattivante",
  "palette.minimal": "Minimal",
  "palette.forest": "Foresta",
  "settings.motion": "Movimento ridotto",
  "settings.motionBody": "Segue l'impostazione del tuo sistema operativo: nessun comando da toccare qui.",

  "style.title": "Stile",
  "style.intro": "Tutto quello che l'app usa per costruire le schermate. Le sezioni sono chiuse: aprile per vedere.",
  "style.colors": "Colori",
  "style.colorsBody": "Ruoli Material 3 generati dal colore della palette scelta. Nessun blu.",
  "style.type": "Testo",
  "style.buttons": "Bottoni",
  "style.fields": "Campi",
  "style.choices": "Scelte",
  "style.provenance": "Provenienza dei numeri",
  "style.provenanceBody": "Ogni grandezza dice se è misurata, derivata o stimata.",
  "style.states": "Stati",
  "style.layout": "Layout",
  "style.layoutBody": "Telefono: barra in basso. Tablet: barra laterale. Desktop: barra laterale con più spazio.",
  "style.sampleHeadline": "Titolo grande",
  "style.sampleTitle": "Titolo di sezione",
  "style.sampleBody": "Testo di lettura, pensato per frasi brevi e numeri chiari.",
  "style.sampleLabel": "ETICHETTA PICCOLA",
  "style.sampleMono": "72,4 kg · 1 881 kcal",
  "style.btnFilled": "Salva",
  "style.btnTonal": "Annulla",
  "style.btnText": "Salta",
  "style.btnBusy": "Salvataggio…",
  "style.btnDisabled": "Non disponibile",
  "style.fieldLabel": "Peso (kg)",
  "style.fieldHint": "Al mattino, a digiuno",
  "style.fieldError": "Inserisci un numero",
  "style.switch": "Promemoria del check-in",
  "style.chipRun": "Corsa",
  "style.chipCali": "Calisthenics",
  "style.chipBike": "Bici",
  "style.measured": "Misurato",
  "style.derived": "Derivato",
  "style.estimated": "Stimato",
  "style.loading": "Caricamento",
  "style.emptyTitle": "Nessun pasto",
  "style.emptyBody": "Aggiungi il primo pasto del giorno.",
  "style.emptyAction": "Aggiungi",
  "style.errorTitle": "Backup non valido",
  "style.errorBody": "Il file non è stato letto. Nessun dato è stato modificato.",
  "style.errorAction": "Riprova",

  "notFound.title": "Pagina non trovata",
  "notFound.back": "Torna a Oggi",
} as const;

export type MessageKey = keyof typeof it;

const en: Record<MessageKey, string> = {
  "app.name": "Sinew",
  "skip": "Skip to content",
  "nav.label": "Main navigation",
  "nav.today": "Today",
  "nav.styleGuide": "Style",
  "nav.settings": "Settings",

  "today.title": "Today",
  "today.emptyTitle": "Nothing to show yet",
  "today.emptyBody": "Meals, workouts and check-ins will appear here in upcoming versions.",
  "today.openStyle": "See the style",

  "settings.title": "Settings",
  "settings.language": "Language",
  "settings.languageHint": "Applies immediately and stays saved on this device.",
  "settings.language.it": "Italiano",
  "settings.language.en": "English",
  "settings.palette": "Palette",
  "settings.paletteHint": "Changes the app's colours. Applies immediately and stays saved on this device.",
  "palette.vivid": "Vivid",
  "palette.minimal": "Minimal",
  "palette.forest": "Forest",
  "settings.motion": "Reduced motion",
  "settings.motionBody": "Follows your operating system setting: nothing to switch here.",

  "style.title": "Style",
  "style.intro": "Everything the app uses to build its screens. Sections are collapsed: open them to look.",
  "style.colors": "Colours",
  "style.colorsBody": "Material 3 roles generated from the chosen palette colour. No blue.",
  "style.type": "Type",
  "style.buttons": "Buttons",
  "style.fields": "Fields",
  "style.choices": "Choices",
  "style.provenance": "Where numbers come from",
  "style.provenanceBody": "Every quantity says whether it is measured, derived or estimated.",
  "style.states": "States",
  "style.layout": "Layout",
  "style.layoutBody": "Phone: bottom bar. Tablet: side rail. Desktop: side rail with more room.",
  "style.sampleHeadline": "Large headline",
  "style.sampleTitle": "Section title",
  "style.sampleBody": "Reading text, made for short sentences and clear numbers.",
  "style.sampleLabel": "SMALL LABEL",
  "style.sampleMono": "72.4 kg · 1,881 kcal",
  "style.btnFilled": "Save",
  "style.btnTonal": "Cancel",
  "style.btnText": "Skip",
  "style.btnBusy": "Saving…",
  "style.btnDisabled": "Unavailable",
  "style.fieldLabel": "Weight (kg)",
  "style.fieldHint": "Morning, fasting",
  "style.fieldError": "Enter a number",
  "style.switch": "Check-in reminder",
  "style.chipRun": "Running",
  "style.chipCali": "Calisthenics",
  "style.chipBike": "Cycling",
  "style.measured": "Measured",
  "style.derived": "Derived",
  "style.estimated": "Estimated",
  "style.loading": "Loading",
  "style.emptyTitle": "No meals",
  "style.emptyBody": "Add the first meal of the day.",
  "style.emptyAction": "Add",
  "style.errorTitle": "Invalid backup",
  "style.errorBody": "The file could not be read. Nothing was changed.",
  "style.errorAction": "Try again",

  "notFound.title": "Page not found",
  "notFound.back": "Back to Today",
};

export const MESSAGES: Record<Locale, Record<MessageKey, string>> = { it, en };

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Picks the first supported language from the browser list; Italian is the default. */
export function pickLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    const match = LOCALES.find((l) => l === base);
    if (match !== undefined) return match;
  }
  return "it";
}
