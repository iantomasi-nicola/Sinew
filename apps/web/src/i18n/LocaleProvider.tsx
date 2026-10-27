import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { isLocale, MESSAGES, pickLocale, type Locale, type MessageKey } from "./messages";

const STORAGE_KEY = "sinew.locale";

/** Storage can be blocked (private mode, policy): the app must work without it. */
function readStored(): Locale | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isLocale(value) ? value : null;
  } catch {
    return null;
  }
}

function writeStored(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Not persisted: the choice still applies until the page is closed.
  }
}

interface LocaleContextValue {
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
  readonly t: (key: MessageKey) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children, initial }: { readonly children: ReactNode; readonly initial?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(() => initial ?? readStored() ?? pickLocale(navigator.languages));
  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    writeStored(next);
    document.documentElement.lang = next;
  }, []);
  const value = useMemo<LocaleContextValue>(() => ({ locale, setLocale, t: (key) => MESSAGES[locale][key] }), [locale, setLocale]);
  document.documentElement.lang = locale;
  return <LocaleContext value={value}>{children}</LocaleContext>;
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (value === null) throw new Error("useLocale must be used inside LocaleProvider");
  return value;
}

export function useT(): (key: MessageKey) => string {
  return useLocale().t;
}
