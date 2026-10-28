import type { Aisle, Food, FoodSource } from "./food";
import type { Price } from "./money";
import { normalizeBarcode, normalizeName } from "./offmap";
import type { Recipe } from "./recipe";

/**
 * Search and filters for foods and recipes. Pure and deterministic: the same input always gives the same output,
 * nothing is mutated, nothing is stored between calls.
 *
 * How a query is read
 * - It is normalised with `normalizeName` (lower case, no accents, no punctuation) and split into words. The order of the words
 *   does not matter and ALL of them must match (AND), as in the old Engine.
 * - A query that is a valid GTIN (EAN-8/13, UPC-A, GTIN-14, with its check digit) searches by barcode only.
 * - An empty query lists everything (favourites, habits, then name): the browse view.
 *
 * How a hit is scored: each query word takes the score of the BEST way it matches (`MATCH_SCORES`), the scores add up, and a name
 * that is exactly the query words (in any order) earns `EXACT_NAME_BONUS`. Every hit says how it matched (`matches`), so the screen
 * can explain a result instead of guessing.
 *
 * Ties are broken by what the caller passes (favourites, then how often the athlete uses it), then by name, then by id.
 */

// ---------------------------------------------------------------- scoring

export type MatchKind =
  | "barcode"
  | "name-start"
  | "name-word"
  | "name-prefix"
  | "name-substring"
  | "brand"
  | "ingredient"
  | "ending"
  | "typo";

/**
 * Points of one query word, best match wins.
 * name-start: the name begins with the word. name-word: the word is a whole word of the name. name-prefix: it begins a longer word.
 * name-substring: it is inside a word. brand / ingredient: it is found in the brand (foods) or in an ingredient name (recipes).
 * ending: the same word with another ending ("mele"/"mela", "eggs"/"egg"). typo: one wrong, missing, extra or swapped letter.
 */
export const MATCH_SCORES: Readonly<Record<MatchKind, number>> = Object.freeze({
  barcode: 100,
  "name-start": 50,
  "name-word": 40,
  "name-prefix": 35,
  "name-substring": 30,
  brand: 20,
  ingredient: 15,
  ending: 12,
  typo: 8,
});

/** Added when the name holds exactly the query words, in any order. */
export const EXACT_NAME_BONUS = 100;
/** A word shorter than this is never corrected for a typo: with so few letters one edit is a different word ("riso", "rosa"). */
export const TYPO_MIN_LENGTH = 5;
/** A word shorter than this never matches by another ending ("mela"/"melo" is fine, "ok"/"oh" is not). */
export const ENDING_MIN_LENGTH = 4;
export const DEFAULT_SEARCH_LIMIT = 50;

/** A span of a string, in UTF-16 offsets of the ORIGINAL text, end excluded. Not HTML: the screen decides how to draw it. */
export type TextRange = Readonly<{ start: number; end: number }>;

export type TokenMatch = Readonly<{ token: string; field: "name" | "brand" | "ingredient" | "barcode"; kind: MatchKind }>;

export type SearchMode = "all" | "text" | "barcode";

export type SearchOptions = Readonly<{
  /** Most hits to return; the number found is still reported in `total`. A positive whole number, default `DEFAULT_SEARCH_LIMIT`. */
  limit?: number;
  /** Ids the athlete starred: first among equal scores. */
  favorites?: ReadonlySet<string>;
  /** Id → how many times it was used (from `habitFrequencies`): more first among equal scores, after favourites. */
  habits?: ReadonlyMap<string, number>;
}>;

export type FoodSearchOptions = SearchOptions & Readonly<{
  /** Foods for which this is false are left out (hidden foods, a filter). Pure predicate. */
  include?: (food: Food) => boolean;
}>;

export type RecipeSearchOptions = SearchOptions & Readonly<{
  /** Resolves ingredient ids to names so that a recipe is found by what is in it. Without it only the recipe name is searched. */
  foodsById?: ReadonlyMap<string, Food>;
}>;

export type FoodHit = Readonly<{
  food: Food;
  score: number;
  matches: readonly TokenMatch[];
  /** The name is exactly the query words. */
  exactName: boolean;
  /** Where the query matched, in the original strings. */
  highlight: Readonly<{ name: readonly TextRange[]; brand: readonly TextRange[] }>;
}>;

export type RecipeHit = Readonly<{
  recipe: Recipe;
  score: number;
  matches: readonly TokenMatch[];
  exactName: boolean;
  highlight: Readonly<{ name: readonly TextRange[] }>;
}>;

export type FoodSearchResult = Readonly<{ mode: SearchMode; tokens: readonly string[]; total: number; hits: readonly FoodHit[] }>;
export type RecipeSearchResult = Readonly<{ mode: Exclude<SearchMode, "barcode">; tokens: readonly string[]; total: number; hits: readonly RecipeHit[] }>;

// ---------------------------------------------------------------- text fields

/** A normalised text with its words and where each word starts. */
type Field = Readonly<{ text: string; words: readonly string[]; at: readonly number[] }>;

function makeField(raw: string): Field {
  const text = normalizeName(raw);
  const words: string[] = [];
  const at: number[] = [];
  let pos = 0;
  for (const word of text.split(" ")) {
    if (word !== "") { words.push(word); at.push(pos); }
    pos += word.length + 1;
  }
  return { text, words, at };
}

const EMPTY_FIELD: Field = { text: "", words: [], at: [] };

/** What is searched for one food or recipe. */
type Doc = Readonly<{ name: Field; second: Field }>;

type Found = Readonly<{ kind: MatchKind; field: TokenMatch["field"]; at: number; length: number }>;

const isVowel = (c: string | undefined): boolean => c === "a" || c === "e" || c === "i" || c === "o" || c === "u";
const hasDigit = (s: string): boolean => /\p{N}/u.test(s);

/** True when `a` and `b` differ by at most one inserted, deleted, changed or swapped neighbouring letter. */
function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (la - lb > 1 || lb - la > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

/** The same word with another ending: «mele» for «mela», «eggs» for «egg», «tomatoes» for «tomato». */
function otherEnding(token: string, word: string): boolean {
  if (token.length < ENDING_MIN_LENGTH || token === word) return false;
  if (token.length === word.length && isVowel(token[token.length - 1]) && isVowel(word[word.length - 1])) {
    return token.slice(0, -1) === word.slice(0, -1);
  }
  if (token.endsWith("s") && word === token.slice(0, -1)) return true;
  return token.length > ENDING_MIN_LENGTH && token.endsWith("es") && word === token.slice(0, -2);
}

/** One wrong letter, also in the beginning of a longer word (the athlete is still typing). */
function typoOf(token: string, word: string): boolean {
  if (withinOneEdit(token, word)) return true;
  return word.length > token.length && (withinOneEdit(token, word.slice(0, token.length)) || withinOneEdit(token, word.slice(0, token.length + 1)));
}

function variantIn(token: string, field: Field, kind: "ending" | "typo", where: TokenMatch["field"]): Found | null {
  if (hasDigit(token)) return null;
  if (kind === "typo" && token.length < TYPO_MIN_LENGTH) return null;
  for (let i = 0; i < field.words.length; i++) {
    const word = field.words[i] as string;
    if (kind === "ending" ? otherEnding(token, word) : typoOf(token, word)) {
      return { kind, field: where, at: field.at[i] as number, length: word.length };
    }
  }
  return null;
}

/** The best way `token` matches the document, or null. */
function matchToken(token: string, doc: Doc, secondKind: "brand" | "ingredient"): Found | null {
  const n = doc.name;
  const len = token.length;
  if (n.text.startsWith(token)) return { kind: "name-start", field: "name", at: 0, length: len };
  const whole = n.words.indexOf(token);
  if (whole >= 0) return { kind: "name-word", field: "name", at: n.at[whole] as number, length: len };
  const prefix = n.words.findIndex((w) => w.startsWith(token));
  if (prefix >= 0) return { kind: "name-prefix", field: "name", at: n.at[prefix] as number, length: len };
  const inside = n.text.indexOf(token);
  if (inside >= 0) return { kind: "name-substring", field: "name", at: inside, length: len };
  const other = doc.second.text.indexOf(token);
  if (other >= 0) return { kind: secondKind, field: secondKind, at: other, length: len };
  return (
    variantIn(token, n, "ending", "name") ??
    variantIn(token, doc.second, "ending", secondKind) ??
    variantIn(token, n, "typo", "name") ??
    variantIn(token, doc.second, "typo", secondKind)
  );
}

/** The query as distinct normalised words. */
function tokensOf(query: string): string[] {
  const out: string[] = [];
  for (const word of normalizeName(query).split(" ")) if (word !== "" && !out.includes(word)) out.push(word);
  return out;
}

const sortedKey = (words: readonly string[]): string => [...words].sort().join(" ");

// ---------------------------------------------------------------- ranking

type Candidate<T> = Readonly<{ item: T; id: string; name: string; doc: Doc }>;
type Scored<T> = Readonly<{ cand: Candidate<T>; score: number; matches: readonly TokenMatch[]; found: readonly (Found & { token: string })[]; exactName: boolean }>;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function scoreCandidate<T>(cand: Candidate<T>, tokens: readonly string[], secondKind: "brand" | "ingredient"): Scored<T> | null {
  let score = 0;
  const matches: TokenMatch[] = [];
  const found: (Found & { token: string })[] = [];
  for (const token of tokens) {
    const f = matchToken(token, cand.doc, secondKind);
    if (f === null) return null;
    score += MATCH_SCORES[f.kind];
    matches.push({ token, field: f.field, kind: f.kind });
    found.push({ ...f, token });
  }
  const exactName = tokens.length > 0 && sortedKey(cand.doc.name.words) === sortedKey(tokens);
  return { cand, score: exactName ? score + EXACT_NAME_BONUS : score, matches, found, exactName };
}

function limitOf(options: SearchOptions): number {
  const n = options.limit;
  return n !== undefined && Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_SEARCH_LIMIT;
}

/** Best first; equal scores: starred, more used, name (by code unit, so no locale changes the order), raw name, id. */
function ordered<T>(rows: readonly Scored<T>[], options: SearchOptions): Scored<T>[] {
  const fav = options.favorites;
  const habits = options.habits;
  return [...rows].sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const fa = fav?.has(a.cand.id) === true ? 1 : 0;
    const fb = fav?.has(b.cand.id) === true ? 1 : 0;
    if (fa !== fb) return fb - fa;
    const ha = habits?.get(a.cand.id) ?? 0;
    const hb = habits?.get(b.cand.id) ?? 0;
    if (ha !== hb) return hb - ha;
    return compareText(a.cand.doc.name.text, b.cand.doc.name.text) || compareText(a.cand.name, b.cand.name) || compareText(a.cand.id, b.cand.id);
  });
}

// ---------------------------------------------------------------- highlight

type Mapped = Readonly<{ from: readonly number[]; to: readonly number[] }>;

/**
 * For every character of `normalizeName(original)`, the span of the original it came from.
 * Null if the character-by-character reading does not reproduce `normalizeName` exactly (a context-dependent lower-casing):
 * then no highlight is better than a wrong one.
 */
function mapNormalized(original: string): Mapped | null {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  let i = 0;
  for (const cp of original) {
    const end = i + cp.length;
    if (/^\p{M}$/u.test(cp)) {
      if (to.length > 0) to[to.length - 1] = end;
    } else {
      const n = normalizeName(cp);
      if (n === "") {
        if (text !== "" && !text.endsWith(" ")) { text += " "; from.push(i); to.push(end); }
      } else {
        for (const c of n) { text += c; from.push(i); to.push(end); }
      }
    }
    i = end;
  }
  if (text.endsWith(" ")) { from.pop(); to.pop(); text = text.slice(0, -1); }
  return text === normalizeName(original) ? { from, to } : null;
}

function rangesIn(original: string, spans: readonly Readonly<{ at: number; length: number }>[]): readonly TextRange[] {
  if (spans.length === 0) return [];
  const map = mapNormalized(original);
  if (map === null) return [];
  const raw: TextRange[] = [];
  for (const s of spans) {
    const start = map.from[s.at];
    const end = map.to[s.at + s.length - 1];
    if (start !== undefined && end !== undefined) raw.push({ start, end });
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: TextRange[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last !== undefined && r.start <= last.end) merged[merged.length - 1] = { start: last.start, end: r.end > last.end ? r.end : last.end };
    else merged.push(r);
  }
  return merged;
}

// ---------------------------------------------------------------- foods

type FoodEntry = Candidate<Food> & Readonly<{ barcode: string | null }>;

/** The foods ready to search: build it once when the list changes and reuse it for every keystroke. Plain data, no hidden state. */
export type FoodIndex = Readonly<{
  entries: readonly FoodEntry[];
  byBarcode: ReadonlyMap<string, readonly number[]>;
}>;

/** Reads the names, brands and barcodes once. A repeated id keeps its first food. */
export function buildFoodIndex(foods: readonly Food[]): FoodIndex {
  const seen = new Set<string>();
  const entries: FoodEntry[] = [];
  const byBarcode = new Map<string, number[]>();
  for (const food of foods) {
    if (seen.has(food.id)) continue;
    seen.add(food.id);
    let barcode: string | null = null;
    if (food.barcode !== null) {
      const n = normalizeBarcode(food.barcode);
      barcode = n.ok ? n.value : food.barcode;
      const list = byBarcode.get(barcode);
      if (list === undefined) byBarcode.set(barcode, [entries.length]);
      else list.push(entries.length);
    }
    const doc: Doc = { name: makeField(food.name), second: food.brand === null ? EMPTY_FIELD : makeField(food.brand) };
    entries.push({ item: food, id: food.id, name: food.name, doc, barcode });
  }
  return { entries, byBarcode };
}

function isFoodIndex(source: readonly Food[] | FoodIndex): source is FoodIndex {
  return !Array.isArray(source);
}

function foodHit(row: Scored<Food>, mode: SearchMode): FoodHit {
  const food = row.cand.item;
  const spans = (field: TokenMatch["field"]) => row.found.filter((f) => f.field === field);
  return {
    food,
    score: row.score,
    matches: row.matches,
    exactName: row.exactName,
    highlight: mode === "text"
      ? { name: rangesIn(food.name, spans("name")), brand: food.brand === null ? [] : rangesIn(food.brand, spans("brand")) }
      : { name: [], brand: [] },
  };
}

/**
 * Finds foods. `source` is the list or, for speed, a `FoodIndex` built once. See the header of this file for the rules.
 * A query that is a valid barcode returns only the foods with that code (mode `barcode`), even if none: then the app can offer to fetch it.
 */
export function searchFoods(source: readonly Food[] | FoodIndex, query: string, options: FoodSearchOptions = {}): FoodSearchResult {
  const index = isFoodIndex(source) ? source : buildFoodIndex(source);
  const include = options.include;
  const limit = limitOf(options);
  const entries = include === undefined ? index.entries : index.entries.filter((e) => include(e.item));

  const typed = query.trim();
  if (/^[\d\s-]+$/.test(typed)) {
    const code = normalizeBarcode(typed);
    if (code.ok) {
      const rows: Scored<Food>[] = [];
      for (const i of index.byBarcode.get(code.value) ?? []) {
        const e = index.entries[i] as FoodEntry;
        if (include === undefined || include(e.item)) {
          rows.push({ cand: e, score: MATCH_SCORES.barcode, matches: [{ token: code.value, field: "barcode", kind: "barcode" }], found: [], exactName: false });
        }
      }
      const sorted = ordered(rows, options);
      return { mode: "barcode", tokens: [code.value], total: sorted.length, hits: sorted.slice(0, limit).map((r) => foodHit(r, "barcode")) };
    }
  }

  const tokens = tokensOf(query);
  if (tokens.length === 0) {
    const rows: Scored<Food>[] = entries.map((cand) => ({ cand, score: 0, matches: [], found: [], exactName: false }));
    const sorted = ordered(rows, options);
    return { mode: "all", tokens, total: sorted.length, hits: sorted.slice(0, limit).map((r) => foodHit(r, "all")) };
  }
  const rows: Scored<Food>[] = [];
  for (const cand of entries) {
    const row = scoreCandidate(cand, tokens, "brand");
    if (row !== null) rows.push(row);
  }
  const sorted = ordered(rows, options);
  return { mode: "text", tokens, total: sorted.length, hits: sorted.slice(0, limit).map((r) => foodHit(r, "text")) };
}

// ---------------------------------------------------------------- recipes

/**
 * Finds recipes by name and by the names of their ingredients (the name counts more). Same rules as `searchFoods`.
 * Recipes are few, so there is no index. An ingredient whose food is unknown is skipped.
 */
export function searchRecipes(recipes: readonly Recipe[], query: string, options: RecipeSearchOptions = {}): RecipeSearchResult {
  const seen = new Set<string>();
  const cands: Candidate<Recipe>[] = [];
  for (const recipe of recipes) {
    if (seen.has(recipe.id)) continue;
    seen.add(recipe.id);
    const names: string[] = [];
    for (const ing of recipe.ingredients) {
      const food = options.foodsById?.get(ing.foodId);
      if (food !== undefined) names.push(food.name);
    }
    cands.push({ item: recipe, id: recipe.id, name: recipe.name, doc: { name: makeField(recipe.name), second: names.length === 0 ? EMPTY_FIELD : makeField(names.join(" ")) } });
  }
  const limit = limitOf(options);
  const tokens = tokensOf(query);
  const rows: Scored<Recipe>[] = [];
  for (const cand of cands) {
    if (tokens.length === 0) rows.push({ cand, score: 0, matches: [], found: [], exactName: false });
    else {
      const row = scoreCandidate(cand, tokens, "ingredient");
      if (row !== null) rows.push(row);
    }
  }
  const sorted = ordered(rows, options);
  const hits: RecipeHit[] = sorted.slice(0, limit).map((r) => ({
    recipe: r.cand.item,
    score: r.score,
    matches: r.matches,
    exactName: r.exactName,
    highlight: { name: rangesIn(r.cand.item.name, r.found.filter((f) => f.field === "name")) },
  }));
  return { mode: tokens.length === 0 ? "all" : "text", tokens, total: sorted.length, hits };
}

// ---------------------------------------------------------------- filters

/**
 * Every field that is given must hold (AND). Inside a list, any value will do (OR): `aisles: ["dairy", "bakery"]`.
 * A field that is absent, and an empty list, restrict nothing (a row of chips with none chosen shows everything).
 */
export type FoodFilter = Readonly<{
  /** Aisles to keep; `null` in the list means «no aisle set». */
  aisles?: readonly (Aisle | null)[];
  sources?: readonly FoodSource[];
  /** true: only confirmed foods. false: only foods still to complete. */
  confirmed?: boolean;
  /** true: only foods with a price in `context.prices`. false: only foods without. Without `context.prices` no food has a price. */
  hasPrice?: boolean;
  /** true: only foods with a usual pack. false: only without. */
  hasPack?: boolean;
  /** true: only foods counted by the piece. false: only without. */
  hasPiece?: boolean;
  /** true: only foods in `context.favorites`. false: only the others. */
  favorite?: boolean;
  /** `visible` (default) leaves out the foods in `context.hidden`, `hidden` keeps only them, `all` ignores hiding. */
  visibility?: "visible" | "hidden" | "all";
}>;

export type FoodFilterContext = Readonly<{
  prices?: ReadonlyMap<string, Price>;
  favorites?: ReadonlySet<string>;
  hidden?: ReadonlySet<string>;
}>;

/** The foods that pass every part of the filter, in their original order. */
export function filterFoods(foods: readonly Food[], filter: FoodFilter, context: FoodFilterContext = {}): readonly Food[] {
  const visibility = filter.visibility ?? "visible";
  return foods.filter((food) => {
    if (filter.aisles !== undefined && filter.aisles.length > 0 && !filter.aisles.includes(food.aisle)) return false;
    if (filter.sources !== undefined && filter.sources.length > 0 && !filter.sources.includes(food.source)) return false;
    if (filter.confirmed !== undefined && food.confirmed !== filter.confirmed) return false;
    if (filter.hasPrice !== undefined && (context.prices?.has(food.id) === true) !== filter.hasPrice) return false;
    if (filter.hasPack !== undefined && (food.packSize !== null) !== filter.hasPack) return false;
    if (filter.hasPiece !== undefined && (food.pieceSize !== null) !== filter.hasPiece) return false;
    if (filter.favorite !== undefined && (context.favorites?.has(food.id) === true) !== filter.favorite) return false;
    const hidden = context.hidden?.has(food.id) === true;
    if (visibility === "visible" && hidden) return false;
    if (visibility === "hidden" && !hidden) return false;
    return true;
  });
}
