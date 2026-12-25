/*
  Shared Intl formatters. Building an `Intl.DateTimeFormat` or `Intl.NumberFormat` loads locale data and costs milliseconds
  (about 15 ms for the first one on a phone), and screens used to build one on every render. One formatter per locale and
  options is built once and reused; the options are plain data, so the pair is its own cache key.
*/

type Factory<T> = (locale: string, options?: object) => T;

/**
 * The app's two languages as the formatting locales the screens agree on. A bare «en» formats dates the American way
 * (month before day) while the screens that name their locale use British order: one rule here keeps every screen alike.
 */
const FORMATTING: Readonly<Record<string, string>> = { en: "en-GB" };

function cached<T>(build: Factory<T>): Factory<T> {
  const made = new Map<string, T>();
  return (requested, options) => {
    const locale = FORMATTING[requested] ?? requested;
    const key = `${locale}|${options === undefined ? "" : JSON.stringify(options)}`;
    let format = made.get(key);
    if (format === undefined) {
      format = build(locale, options);
      made.set(key, format);
    }
    return format;
  };
}

export const dateTimeFormat = cached<Intl.DateTimeFormat>((locale, options) => new Intl.DateTimeFormat(locale, options as Intl.DateTimeFormatOptions));
export const numberFormat = cached<Intl.NumberFormat>((locale, options) => new Intl.NumberFormat(locale, options as Intl.NumberFormatOptions));
export const pluralRules = cached<Intl.PluralRules>((locale, options) => new Intl.PluralRules(locale, options as Intl.PluralRulesOptions));
