import { normalizeName, type Aisle, type Food, type FoodRole } from "@sinew/domain";
import type { Loaded } from "./records";

export type Sort = "name" | "recent";

type Words = readonly string[];
const wordsOf = (query: string): Words => normalizeName(query).split(" ").filter((w) => w !== "");
const barcodeDigits = (query: string): string | null => {
  const digits = query.replace(/[\s-]/g, "");
  return /^\d{3,}$/.test(digits) ? digits : null;
};

/** What a food is searched by: its name and brand, read and normalised once. */
const haystackOf = (food: Food): string => normalizeName(`${food.name} ${food.brand ?? ""}`);

function matchesWords(food: Food, haystack: string, words: Words, digits: string | null): boolean {
  if (words.length === 0) return true;
  if (words.every((w) => haystack.includes(w))) return true;
  return digits !== null && food.barcode !== null && food.barcode.includes(digits);
}

/** Every word typed must be in the name or the brand; digits are also looked for in the barcode. */
export function matchesFood(food: Food, query: string): boolean {
  return matchesWords(food, haystackOf(food), wordsOf(query), barcodeDigits(query));
}

type Entry = Readonly<{ food: Food; name: string; haystack: string }>;
type Indexed = Readonly<{ locale: string; entries: readonly Entry[] }>;

/** One index per list of foods: it lives as long as the list does (a new list after a write makes a new index). */
const indexes = new WeakMap<readonly Food[], Indexed>();

/**
 * The foods in name order with their normalised name and brand, built once per list and language. A keystroke then only compares
 * strings that are already prepared: it does not normalise, collate or sort 5 000 foods again (docs/PERFORMANCE.md, SNW-7501).
 */
function indexOf(items: readonly Food[], locale: string): readonly Entry[] {
  const known = indexes.get(items);
  if (known !== undefined && known.locale === locale) return known.entries;
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const entries = items
    .map((food) => ({ food, raw: food.name }))
    .sort((a, b) => collator.compare(a.raw, b.raw))
    .map(({ food, raw }): Entry => ({ food, name: normalizeName(raw), haystack: haystackOf(food) }));
  indexes.set(items, { locale, entries });
  return entries;
}

export function orderFoods(loaded: Loaded<Food>, query: string, sort: Sort, locale: string): readonly Food[] {
  const needle = normalizeName(query);
  const words = wordsOf(query);
  const digits = barcodeDigits(query);
  const first: Entry[] = [];
  const rest: Entry[] = [];
  // The index is in name order, so the two groups (name starts with the query, everything else) already are.
  for (const entry of indexOf(loaded.items, locale)) {
    if (!matchesWords(entry.food, entry.haystack, words, digits)) continue;
    (needle !== "" && entry.name.startsWith(needle) ? first : rest).push(entry);
  }
  if (sort === "recent") {
    const touched = (e: Entry): number => loaded.touched.get(e.food.id) ?? 0;
    // Array.prototype.sort is stable: equal times keep the name order.
    const byRecent = (a: Entry, b: Entry): number => touched(b) - touched(a);
    first.sort(byRecent);
    rest.sort(byRecent);
  }
  return [...first, ...rest].map((e) => e.food);
}

/** The aisle and role asked for: empty is «any», `none` is «not set». Read from the address by the page. */
export interface FoodFilter {
  readonly aisle: Aisle | "none" | "";
  readonly role: FoodRole | "none" | "";
}

/** The foods of an already ordered list that have the aisle and the role asked for, in the same order. */
export function filterFoods(foods: readonly Food[], filter: FoodFilter): readonly Food[] {
  if (filter.aisle === "" && filter.role === "") return foods;
  const fits = (food: Food): boolean =>
    (filter.aisle === "" || (filter.aisle === "none" ? food.aisle === null : food.aisle === filter.aisle)) && (filter.role === "" || (filter.role === "none" ? food.role === null : food.role === filter.role));
  return foods.filter(fits);
}
