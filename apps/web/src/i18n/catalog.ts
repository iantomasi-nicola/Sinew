import { useCallback } from "react";
import { useLocale } from "./LocaleProvider";
import type { Locale } from "./messages";

/** Texts of a screen that loads on demand, in both languages. They live beside the screen, so the initial bundle does not carry them. */
export type Catalog<K extends string> = Readonly<Record<Locale, Readonly<Record<K, string>>>>;

/** `t` for one catalog, following the chosen language like the shared `useT`. */
export function useCatalog<K extends string>(catalog: Catalog<K>): (key: K) => string {
  const { locale } = useLocale();
  return useCallback((key: K) => catalog[locale][key], [catalog, locale]);
}
