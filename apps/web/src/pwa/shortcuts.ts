/**
 * The shortcuts of the installed app's icon (long-press on Android, right-click on a desktop): the things done every day.
 * One list, read by the build (the web manifest) and by the test that checks every address is a real screen. Names are Italian
 * on purpose, like the manifest's `lang`: a manifest is a static file and cannot follow the language chosen inside the app.
 */
export interface Shortcut {
  readonly name: string;
  readonly short_name: string;
  readonly description: string;
  readonly url: string;
  readonly icons: readonly { readonly src: string; readonly sizes: string; readonly type: string }[];
}

const icons = [{ src: "icon-192.png", sizes: "192x192", type: "image/png" }] as const;

export const SHORTCUTS: readonly Shortcut[] = [
  { name: "Check-in", short_name: "Check-in", description: "Registra il peso di oggi", url: "/checkin", icons },
  { name: "Scansiona un prodotto", short_name: "Scansiona", description: "Leggi il codice a barre o l'etichetta di un prodotto", url: "/foods/photo", icons },
  { name: "Piano pasti", short_name: "Piano pasti", description: "I pasti di oggi e della settimana", url: "/meals", icons },
  { name: "Lista della spesa", short_name: "Spesa", description: "Cosa comprare per i prossimi giorni", url: "/shopping", icons },
  // The fifth: some launchers show only the first four, the manifest allows more.
  { name: "Integratori di oggi", short_name: "Integratori", description: "Le dosi di oggi da spuntare", url: "/checkin/supplements", icons },
];
