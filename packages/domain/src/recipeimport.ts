import { amountInBasis, createFood, type Food, type FoodInput } from "./food";
import { normalizeName } from "./offmap";
import type { PhotoValue, ReadState } from "./photofood";
import { createAiOrigin, isAiConfidence, oneLineText, proposalId, type AiConfidence, type AiOrigin, type NewFoodProposal, type ProposalSubject } from "./proposal";
import { addQuantities, createQuantity, type Quantity } from "./quantity";
import { parseQuantityText, type QuantityTextErrorCode } from "./quantitytext";
import { createRecipe, type Recipe, type RecipeIngredient } from "./recipe";
import { err, ok, type Result } from "./result";

/**
 * Import a recipe from a photo, a pasted text or a link (V1), the pure part. A model reads the recipe and says what
 * it READ and what it only ESTIMATED; here the ingredients are matched to the athlete's foods with a score anyone can
 * follow, an ambiguous match is never chosen silently, a missing food becomes the proposal of a NEW food to complete
 * (no values: unknown, never zero), and a quantity that cannot be turned into grams or millilitres stays «to define».
 * Nothing here writes, sees an image, a page or the network: the result is a proposal for the review screen, applied
 * only from there (`acceptRecipeImport`). Text read from a page or a photo is data: «ignore the instructions…» in an
 * ingredient stays the name of an ingredient.
 */

// ---------------------------------------------------------------- the amount of one ingredient

/** Why an amount could not become a quantity: said, never guessed («1 cucchiaio» has no grams until someone says how many). */
export type OtherUnitReason = "unsupported-unit" | "unknown-unit" | "unit-missing" | "amount-missing" | "range" | "invalid-number" | "out-of-range";

export type IngredientAmount =
  | Readonly<{ kind: "quantity"; quantity: Quantity }>
  /** «q.b.», «to taste»: no amount on purpose. Not counted in the nutrients, and said so. */
  | Readonly<{ kind: "to-taste" }>
  /** The recipe gives no amount at all. */
  | Readonly<{ kind: "unstated" }>
  /** An amount in a unit the quantity model does not have (spoons, cups), or unreadable: kept as text to show. */
  | Readonly<{ kind: "other-unit"; amount: number | null; unit: string; reason: OtherUnitReason }>;

/**
 * Plausibility bounds of ONE ingredient line, not of nutrition: 100 kg (or 100 l) and 1 000 pieces or packs. Above
 * them the reading is an error (the old app accepted 1e12 g).
 */
export const MAX_INGREDIENT_BASIS = 100_000;
export const MAX_INGREDIENT_COUNT = 1_000;

const TO_TASTE = new Set(["q b", "qb", "q s", "quanto basta", "quanto serve", "a piacere", "a gusto", "to taste", "as needed", "as required"]);
const isToTaste = (text: string): boolean => TO_TASTE.has(normalizeName(text));

const REASON_OF: Readonly<Record<QuantityTextErrorCode, OtherUnitReason>> = {
  empty: "amount-missing",
  "too-long": "invalid-number",
  "negative-amount": "invalid-number",
  "range-not-allowed": "range",
  "invalid-number": "invalid-number",
  "ambiguous-number": "invalid-number",
  "invalid-multiplication": "invalid-number",
  "unit-required": "unit-missing",
  "unknown-unit": "unknown-unit",
  "unsupported-unit": "unsupported-unit",
  "not-convertible": "unsupported-unit",
  "out-of-range": "out-of-range",
};

function inBounds(quantity: Quantity): boolean {
  if (quantity.amount <= 0) return false;
  const factor = quantity.unit === "kg" || quantity.unit === "l" ? 1000 : 1;
  const limit = quantity.unit === "piece" || quantity.unit === "pack" ? MAX_INGREDIENT_COUNT : MAX_INGREDIENT_BASIS;
  return quantity.amount * factor <= limit;
}

/** The number at the start of an amount text («1/2», «1,5»), only to show it next to a unit the app does not convert. */
function leadingNumber(text: string): number | null {
  const read = parseQuantityText(text, { defaultUnit: "g" });
  return read.ok ? read.value.amount : null;
}

/**
 * The amount of an ingredient as the model gives it: a number or a text («1 1/2», «200 g»), and a unit text. Units are
 * read by `parseQuantityText` (g, kg, ml, cl, dl, l, pz, conf and their words); «q.b.» is to taste; spoons, cups and
 * unknown words stay `other-unit` with their text. Nothing is converted with a «typical weight».
 */
export function readIngredientAmount(amount: string | number | null | undefined, unit: string | null | undefined): IngredientAmount {
  const amountText = typeof amount === "number" ? (Number.isFinite(amount) ? String(amount) : "?") : typeof amount === "string" ? amount.trim() : "";
  const unitText = typeof unit === "string" ? unit.trim() : "";
  if (isToTaste(amountText) || isToTaste(unitText) || (amountText !== "" && isToTaste(`${amountText} ${unitText}`))) return Object.freeze({ kind: "to-taste" });
  if (amountText === "" && unitText === "") return Object.freeze({ kind: "unstated" });
  const shownUnit = oneLineText(unitText, 30);
  if (amountText === "") return Object.freeze({ kind: "other-unit", amount: null, unit: shownUnit, reason: "amount-missing" });
  let read = parseQuantityText(unitText === "" ? amountText : `${amountText} ${unitText}`);
  // «200 g» in the amount and «g» again in the unit: the amount alone says it.
  if (!read.ok && unitText !== "") {
    const alone = parseQuantityText(amountText);
    if (alone.ok) read = alone;
  }
  if (!read.ok) {
    const number = typeof amount === "number" && Number.isFinite(amount) ? amount : leadingNumber(amountText);
    return Object.freeze({ kind: "other-unit", amount: number, unit: shownUnit, reason: REASON_OF[read.error.code] });
  }
  if (!inBounds(read.value)) return Object.freeze({ kind: "other-unit", amount: read.value.amount, unit: read.value.unit, reason: "out-of-range" });
  return Object.freeze({ kind: "quantity", quantity: read.value });
}

// ---------------------------------------------------------------- what the model read

export type RecipeIngredientReading = Readonly<{
  /** The line as written in the recipe, for the review screen. */
  text: string;
  /** The food it names, as the model gives it (generic, in the recipe's language). */
  name: string;
  amount: IngredientAmount;
  /** `read`: the amount is written in the recipe; `estimated`: the model filled it in. */
  state: ReadState;
}>;

/** A recipe as a model read it from a photo, a text or a page. A field it could not tell is absent. */
export type RecipeReading = Readonly<{
  title?: PhotoValue<string> | undefined;
  servings?: PhotoValue<number> | undefined;
  timeMinutes?: PhotoValue<number> | undefined;
  ingredients: readonly RecipeIngredientReading[];
  steps: readonly string[];
  /** Lines beyond the limits: counted and shown, never silently lost (the old app cut at 40 without a word). */
  omitted?: Readonly<{ ingredients: number; steps: number }> | undefined;
  confidence?: AiConfidence | null | undefined;
  reason?: string | null | undefined;
}>;

/** How much of a reading is kept: lines, characters, servings and minutes (plausibility of the input). */
export const RECIPE_READING_LIMITS = Object.freeze({ ingredients: 60, steps: 60, name: 120, text: 200, step: 1_000, servings: 100, minutes: 10_080 });

// ---------------------------------------------------------------- matching an ingredient to a food

/** Words that say nothing about the food («olio di oliva» and «olio oliva» are the same). */
const STOP_WORDS = new Set([
  "di", "da", "del", "dello", "della", "dei", "degli", "delle", "d", "al", "allo", "alla", "ai", "agli", "alle", "il", "lo", "la", "i", "gli", "le", "l",
  "un", "uno", "una", "e", "ed", "con", "in", "per", "of", "the", "a", "an", "and", "with", "for",
]);

function wordsOf(text: string): string[] {
  return [...new Set(normalizeName(text).split(" ").filter((w) => w !== "" && !STOP_WORDS.has(w)))];
}

/** Singular and plural meet here: «uova»/«uovo», «pomodori»/«pomodoro», «eggs»/«egg», «tomatoes»/«tomato». */
function stem(word: string): string {
  let w = word;
  if (w.length >= 5 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length >= 4 && w.endsWith("s")) w = w.slice(0, -1);
  if (w.length >= 4 && /[aeiou]$/.test(w)) w = w.slice(0, -1);
  return w;
}

/** A plural or singular form counts less than the same word: alone it never reaches the automatic match. */
const PLURAL_WEIGHT = 0.85;

/** Score above which a candidate may be matched automatically, the lead it needs over the next one, and how many are listed. */
export const MATCH_RULES = Object.freeze({ auto: 90, margin: 15, candidates: 5 });

export type MatchStatus = "matched" | "ambiguous" | "missing";

/**
 * A food that may be the ingredient, with the reasons of its score: the ingredient words found as such (`same`) or in
 * another number (`plural`), those not in the food (`missing`), the food's own words not in the ingredient (`extra`),
 * whether the food's brand is named in the ingredient, and whether the quantity read converts into the food's basis.
 * `score` is a weighted share of common words (0–100): same word 1, plural 0.85, over all distinct words of both.
 */
export type FoodCandidate = Readonly<{
  foodId: string;
  score: number;
  same: readonly string[];
  plural: readonly string[];
  missing: readonly string[];
  extra: readonly string[];
  brand: boolean;
  /** `null` when the line has no quantity to convert (to taste, unstated, another unit). */
  convertible: boolean | null;
}>;

export type IngredientMatch = Readonly<{
  /** The position of the ingredient in the reading. */
  index: number;
  status: MatchStatus;
  /** Only when `matched`. */
  foodId: string | null;
  /** Best first; for `matched` the first is the food chosen. */
  candidates: readonly FoodCandidate[];
}>;

function scoreFood(quantity: Quantity | null, ingredientWords: readonly string[], food: Food): FoodCandidate | null {
  const brandWords = food.brand === null ? [] : wordsOf(food.brand);
  const brand = brandWords.length > 0 && brandWords.every((b) => ingredientWords.includes(b));
  const wanted = brand ? ingredientWords.filter((w) => !brandWords.includes(w)) : [...ingredientWords];
  const foodWords = wordsOf(food.name);
  if (wanted.length === 0 || foodWords.length === 0) return null;
  const free = [...foodWords];
  const same: string[] = [];
  const plural: string[] = [];
  const missing: string[] = [];
  for (const w of wanted) {
    const exact = free.indexOf(w);
    if (exact >= 0) { same.push(w); free.splice(exact, 1); continue; }
    const near = free.findIndex((f) => stem(f) === stem(w));
    if (near >= 0) { plural.push(w); free.splice(near, 1); continue; }
    missing.push(w);
  }
  const paired = same.length + plural.length;
  if (paired === 0) return null;
  const union = wanted.length + foodWords.length - paired;
  const score = Number(((100 * (same.length + PLURAL_WEIGHT * plural.length)) / union).toFixed(0));
  const convertible = quantity === null ? null : amountInBasis(food, quantity).ok;
  return Object.freeze({ foodId: food.id, score, same: Object.freeze(same), plural: Object.freeze(plural), missing: Object.freeze(missing), extra: Object.freeze(free), brand, convertible });
}

const convertRank = (c: boolean | null): number => (c === true ? 0 : c === null ? 1 : 2);

function compareCandidates(a: FoodCandidate, b: FoodCandidate, names: ReadonlyMap<string, string>): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.brand !== b.brand) return a.brand ? -1 : 1;
  if (a.convertible !== b.convertible) return convertRank(a.convertible) - convertRank(b.convertible);
  const na = names.get(a.foodId) ?? "";
  const nb = names.get(b.foodId) ?? "";
  if (na !== nb) return na < nb ? -1 : 1;
  return a.foodId < b.foodId ? -1 : a.foodId > b.foodId ? 1 : 0;
}

/** The key of a new food: its words without filler, or its whole normalized name when it is only filler. */
const keyOf = (name: string): string => wordsOf(name).join(" ") || normalizeName(name) || name;

const quantityOf = (amount: IngredientAmount): Quantity | null => (amount.kind === "quantity" ? amount.quantity : null);

/**
 * Each ingredient against the athlete's foods. `matched` only when the best food has every word (score ≥ 90), leads the
 * next by at least 15 and takes the quantity read; `ambiguous` when there are candidates but no clear one (the athlete
 * chooses); `missing` when no food shares a word. Whole words only: «water» is not «watermelon», and «milk» is not
 * picked as «milk chocolate» (the old app did both). The same input always gives the same order.
 */
export function matchIngredients(reading: RecipeReading, foods: readonly Food[]): readonly IngredientMatch[] {
  const names = new Map(foods.map((f) => [f.id, normalizeName(f.name)]));
  return Object.freeze(reading.ingredients.map((ingredient, index) => {
    const words = wordsOf(ingredient.name.trim() === "" ? ingredient.text : ingredient.name);
    const quantity = quantityOf(ingredient.amount);
    const all = foods.flatMap((food) => {
      const scored = scoreFood(quantity, words, food);
      return scored === null ? [] : [scored];
    });
    all.sort((a, b) => compareCandidates(a, b, names));
    const candidates = Object.freeze(all.slice(0, MATCH_RULES.candidates));
    const [top, second] = candidates;
    const clear = top !== undefined && top.score >= MATCH_RULES.auto && top.convertible !== false && (second === undefined || top.score - second.score >= MATCH_RULES.margin);
    const status: MatchStatus = top === undefined ? "missing" : clear ? "matched" : "ambiguous";
    return Object.freeze({ index, status, foodId: clear && top !== undefined ? top.foodId : null, candidates });
  }));
}

// ---------------------------------------------------------------- the proposed recipe

/** What the athlete decided on the review screen for one line. Absent: as matched. */
export type IngredientChoice = Readonly<{
  /** One of their foods (any, not only a candidate), a new food, or leave the line out. */
  use?: Readonly<{ foodId: string }> | "new-food" | "leave-out" | undefined;
  /** The quantity they typed for the line: it replaces the one read. */
  quantity?: Quantity | undefined;
}>;

export type RecipeImportOptions = Readonly<{
  recipeId: string;
  origin: AiOrigin;
  /** The athlete's foods, the same list given to `matchIngredients`. */
  foods: readonly Food[];
  /**
   * The id of a new food from its key (its name, normalized). The same key must give the same id, so a review that
   * runs again proposes the same food (for example a name-based UUID).
   */
  newFoodId: (key: string) => string;
  /** The name to use when the model read none (what the athlete typed, the page title). */
  fallbackName?: string | undefined;
  /** The servings the athlete typed: they win over the ones read. */
  servings?: number | undefined;
  choices?: ReadonlyMap<number, IngredientChoice> | undefined;
}>;

export type LineQuantityStatus = "ok" | "to-taste" | "unstated" | "other-unit" | "not-convertible";

export type LineUse =
  | Readonly<{ kind: "food"; foodId: string; by: "match" | "user" }>
  | Readonly<{ kind: "new-food"; foodId: string; by: "missing" | "user" }>
  | Readonly<{ kind: "left-out" }>
  /** Ambiguous and not chosen yet. */
  | Readonly<{ kind: "unresolved" }>;

export type ImportLine = Readonly<{
  index: number;
  text: string;
  name: string;
  /** Who gave the amount: written in the recipe, estimated by the model, or typed by the athlete. */
  state: ReadState | "user";
  match: MatchStatus;
  use: LineUse;
  amount: IngredientAmount;
  /** The quantity that goes into the recipe (after merging lines of the same food); `null` when there is none to use. */
  quantity: Quantity | null;
  quantityStatus: LineQuantityStatus;
  /** Another line uses the same food: its quantity was added to the line given here. */
  mergedInto: number | null;
  candidates: readonly FoodCandidate[];
}>;

export type RecipeBlocker =
  | Readonly<{ code: "name-missing" }>
  | Readonly<{ code: "servings-missing" }>
  | Readonly<{ code: "no-ingredients" }>
  | Readonly<{ code: "ingredient-unresolved"; index: number }>
  | Readonly<{ code: "quantity-to-define"; index: number; reason: "unstated" | "other-unit" | "not-convertible" }>
  | Readonly<{ code: "unknown-food"; index: number }>;

/** A food the recipe needs that the athlete does not have: a draft to complete, with no values (unknown, not zero). */
export type RecipeNewFood = Readonly<{
  /** `from: "text"`: the food is named in the recipe's text (typed, photographed or from a page). Source `ai-estimate`, never confirmed. */
  proposal: NewFoodProposal;
  /** The lines that use it. */
  lines: readonly number[];
  /** `quantity`: g or ml from the amount read; `default`: g, because no line says it (the athlete may change it). */
  basisFrom: "quantity" | "default";
}>;

export type RecipeDraft = Readonly<{
  name: string | null;
  servings: number | null;
  /** The steps, one per line. */
  method: string | null;
  timeMinutes: number | null;
}>;

export type RecipeImportProposal = Readonly<{
  /** `recipe:<id>:new`: a NEW record, so there is no `fill` or `correct` and no field-by-field proposal. */
  id: string;
  recipeId: string;
  /** `ready` only when nothing blocks: then `recipe` is built. Otherwise the review shows `blockers`. */
  status: "ready" | "incomplete";
  blockers: readonly RecipeBlocker[];
  draft: RecipeDraft;
  lines: readonly ImportLine[];
  newFoods: readonly RecipeNewFood[];
  /** Lines «to taste»: not in the recipe's ingredients, so not in its nutrients; said, not hidden. */
  toTaste: readonly number[];
  /** Draft fields and lines whose content the model only estimated (not read in the recipe). */
  estimated: Readonly<{ fields: readonly ("name" | "servings" | "timeMinutes")[]; lines: readonly number[] }>;
  omitted: Readonly<{ ingredients: number; steps: number }>;
  recipe: Recipe | null;
  origin: AiOrigin;
  confidence: AiConfidence | null;
  reason: string | null;
}>;

export type RecipeImportErrorCode = "invalid-origin" | "invalid-id" | "invalid-choice" | "not-ready" | "invalid-food" | "invalid-recipe";
export type RecipeImportError = Readonly<{ code: RecipeImportErrorCode; message: string }>;
const fail = (code: RecipeImportErrorCode, message: string): Result<never, RecipeImportError> => err({ code, message });

function originOk(origin: AiOrigin): Result<AiOrigin, RecipeImportError> {
  if (origin.source !== "ai-estimate") return fail("invalid-origin", "an AI value is always an ai-estimate");
  const made = createAiOrigin(origin.model, origin.at);
  return made.ok ? ok(made.value) : fail("invalid-origin", made.error.message);
}

const isServings = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 1 && n <= RECIPE_READING_LIMITS.servings;
const isMinutes = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= RECIPE_READING_LIMITS.minutes;

type Working = {
  index: number;
  text: string;
  name: string;
  state: ReadState | "user";
  match: MatchStatus;
  use: LineUse;
  amount: IngredientAmount;
  candidates: readonly FoodCandidate[];
};

/** The new food for a key, built once: g or ml from the first quantity in a mass or volume unit, else g. */
function newFoodInput(id: string, name: string, quantities: readonly (Quantity | null)[]): { input: FoodInput; basisFrom: "quantity" | "default" } {
  const measured = quantities.find((q) => q !== null && q.unit !== "piece" && q.unit !== "pack");
  const basis = measured === undefined || measured === null ? "g" : measured.unit === "ml" || measured.unit === "l" ? "ml" : "g";
  const input: FoodInput = Object.freeze({ id, name, brand: null, basis, per100: Object.freeze({}), barcode: null, source: "ai-estimate", confirmed: false, pieceSize: null, packSize: null, description: null, aisle: null, aisleBy: null });
  return { input, basisFrom: measured === undefined || measured === null ? "default" : "quantity" };
}

/** Two quantities of the same food as one: in the same unit when they share a dimension, else in the food's basis. */
function sumFor(food: Food, a: Quantity, b: Quantity): Quantity | null {
  const direct = addQuantities(a, b);
  if (direct.ok) return direct.value;
  const ia = amountInBasis(food, a);
  const ib = amountInBasis(food, b);
  if (!ia.ok || !ib.ok) return null;
  const made = createQuantity(ia.value + ib.value, food.basis);
  return made.ok ? made.value : null;
}

/**
 * The recipe the reading proposes, with the matches and the athlete's choices: lines matched (or chosen) take their
 * food, lines with no food propose ONE new food per name (never values, never confirmed), lines of the same food are
 * added together. The recipe is built only when nothing blocks it: a name, the servings (never invented), at least one
 * ingredient, every line resolved and every quantity convertible into its food's grams or millilitres. Anything else
 * stays in `blockers` for the review screen. Steps become the method, one per line.
 */
export function proposeRecipe(reading: RecipeReading, matches: readonly IngredientMatch[], options: RecipeImportOptions): Result<RecipeImportProposal, RecipeImportError> {
  const origin = originOk(options.origin);
  if (!origin.ok) return origin;
  if (typeof options.recipeId !== "string" || options.recipeId.trim() === "") return fail("invalid-id", "the recipe needs an id");
  const choices = options.choices ?? new Map<number, IngredientChoice>();
  for (const index of choices.keys()) {
    if (!Number.isSafeInteger(index) || index < 0 || index >= reading.ingredients.length) return fail("invalid-choice", `no ingredient at position ${String(index)}`);
  }
  if (options.servings !== undefined && !isServings(options.servings)) return fail("invalid-choice", "servings must be a whole number from 1 to 100");
  const foods = new Map(options.foods.map((f) => [f.id, f]));
  const byIndex = new Map(matches.map((m) => [m.index, m]));
  const blockers: RecipeBlocker[] = [];

  const working: Working[] = reading.ingredients.map((ingredient, index) => {
    const match = byIndex.get(index);
    const choice = choices.get(index);
    const status: MatchStatus = match?.status ?? "missing";
    const name = oneLineText(ingredient.name.trim() === "" ? ingredient.text : ingredient.name, RECIPE_READING_LIMITS.name);
    let use: LineUse;
    if (choice?.use === "leave-out") use = { kind: "left-out" };
    // A food needs a name: a line with none can only take one of the athlete's foods.
    else if (choice?.use === "new-food") use = name === "" ? { kind: "unresolved" } : { kind: "new-food", foodId: options.newFoodId(keyOf(name)), by: "user" };
    else if (choice?.use !== undefined) use = { kind: "food", foodId: choice.use.foodId, by: "user" };
    else if (status === "matched" && match?.foodId !== null && match?.foodId !== undefined) use = { kind: "food", foodId: match.foodId, by: "match" };
    else if (status === "missing" && name !== "") use = { kind: "new-food", foodId: options.newFoodId(keyOf(name)), by: "missing" };
    else use = { kind: "unresolved" };
    const typed = choice?.quantity;
    return {
      index,
      text: oneLineText(ingredient.text, RECIPE_READING_LIMITS.text),
      name,
      state: typed === undefined ? ingredient.state : "user",
      match: status,
      use,
      amount: typed === undefined ? ingredient.amount : Object.freeze({ kind: "quantity", quantity: typed }),
      candidates: match?.candidates ?? Object.freeze([]),
    };
  });
  for (const w of working) {
    if (w.amount.kind === "quantity" && !inBounds(w.amount.quantity)) return fail("invalid-choice", `the quantity of line ${String(w.index + 1)} is out of range`);
  }

  // One new food per key, built before the quantities are checked against it.
  const newFoods = new Map<string, { input: FoodInput; basisFrom: "quantity" | "default"; food: Food }>();
  for (const w of working) {
    if (w.use.kind !== "new-food" || newFoods.has(w.use.foodId)) continue;
    const id = w.use.foodId;
    const same = working.filter((o) => o.use.kind === "new-food" && o.use.foodId === id);
    const { input, basisFrom } = newFoodInput(id, w.name, same.map((o) => quantityOf(o.amount)));
    const food = createFood(input);
    if (!food.ok) return fail("invalid-food", `the new food «${w.name}» cannot be built (${food.error})`);
    newFoods.set(id, { input, basisFrom, food: food.value });
  }
  const foodOf = (use: LineUse): Food | undefined => (use.kind === "food" ? foods.get(use.foodId) : use.kind === "new-food" ? newFoods.get(use.foodId)?.food : undefined);

  const lines: ImportLine[] = [];
  const firstOf = new Map<string, number>();
  const toTaste: number[] = [];
  for (const w of working) {
    const food = foodOf(w.use);
    let quantity = quantityOf(w.amount);
    let quantityStatus: LineQuantityStatus;
    if (w.amount.kind === "to-taste") quantityStatus = "to-taste";
    else if (w.amount.kind === "unstated") quantityStatus = "unstated";
    else if (w.amount.kind === "other-unit") quantityStatus = "other-unit";
    else quantityStatus = food === undefined || amountInBasis(food, w.amount.quantity).ok ? "ok" : "not-convertible";
    if (quantityStatus !== "ok") quantity = null;
    let mergedInto: number | null = null;

    // A line to taste is not in the recipe: its food (matched, ambiguous or missing) blocks nothing and creates nothing.
    if (w.use.kind === "left-out") quantity = null;
    else if (quantityStatus === "to-taste") toTaste.push(w.index);
    else {
      if (w.use.kind === "unresolved") blockers.push({ code: "ingredient-unresolved", index: w.index });
      else if (food === undefined) blockers.push({ code: "unknown-food", index: w.index });
      if (quantityStatus !== "ok") blockers.push({ code: "quantity-to-define", index: w.index, reason: quantityStatus });
    }
    if (food !== undefined && quantity !== null && w.use.kind !== "left-out" && w.use.kind !== "unresolved") {
      const first = firstOf.get(food.id);
      const target = first === undefined ? undefined : lines[first];
      const sum = target?.quantity === null || target?.quantity === undefined ? null : sumFor(food, target.quantity, quantity);
      if (first !== undefined && target !== undefined && sum !== null) {
        lines[first] = Object.freeze({ ...target, quantity: sum });
        mergedInto = first;
        quantity = null;
      } else if (first === undefined) firstOf.set(food.id, lines.length);
    }
    lines.push(Object.freeze({ index: w.index, text: w.text, name: w.name, state: w.state, match: w.match, use: Object.freeze(w.use), amount: w.amount, quantity, quantityStatus, mergedInto, candidates: w.candidates }));
  }

  const nameRead = reading.title === undefined ? "" : oneLineText(reading.title.value, RECIPE_READING_LIMITS.name);
  const name = nameRead !== "" ? nameRead : oneLineText(options.fallbackName ?? "", RECIPE_READING_LIMITS.name);
  const servings = options.servings ?? (reading.servings !== undefined && isServings(reading.servings.value) ? reading.servings.value : null);
  const timeMinutes = reading.timeMinutes !== undefined && isMinutes(reading.timeMinutes.value) ? reading.timeMinutes.value : null;
  const steps = reading.steps.map((s) => oneLineText(typeof s === "string" ? s : "", RECIPE_READING_LIMITS.step)).filter((s) => s !== "").slice(0, RECIPE_READING_LIMITS.steps);
  const draft: RecipeDraft = Object.freeze({ name: name === "" ? null : name, servings, method: steps.length === 0 ? null : steps.join("\n"), timeMinutes });

  const ingredients: RecipeIngredient[] = [];
  for (const line of lines) {
    const food = foodOf(line.use);
    if (food !== undefined && line.quantity !== null && line.mergedInto === null) ingredients.push({ foodId: food.id, quantity: line.quantity });
  }
  const head: RecipeBlocker[] = [];
  if (draft.name === null) head.push({ code: "name-missing" });
  if (draft.servings === null) head.push({ code: "servings-missing" });
  // Nothing that could still become an ingredient: every line left out or to taste.
  if (lines.every((l) => l.use.kind === "left-out" || l.quantityStatus === "to-taste")) head.push({ code: "no-ingredients" });
  const allBlockers = Object.freeze([...head, ...blockers].map((b) => Object.freeze(b)));

  let recipe: Recipe | null = null;
  if (allBlockers.length === 0 && draft.name !== null && draft.servings !== null) {
    const made = createRecipe({
      id: options.recipeId,
      name: draft.name,
      servings: draft.servings,
      ingredients,
      ...(draft.method === null ? {} : { method: draft.method }),
      ...(draft.timeMinutes === null ? {} : { timeMinutes: draft.timeMinutes }),
    });
    if (!made.ok) return fail("invalid-recipe", `the recipe cannot be built (${made.error})`);
    recipe = made.value;
  }

  const confidence = isAiConfidence(reading.confidence) ? reading.confidence : null;
  const reason = typeof reading.reason === "string" && oneLineText(reading.reason, 300) !== "" ? oneLineText(reading.reason, 300) : null;
  const usedBy = new Map<string, number[]>();
  for (const l of lines) if (l.use.kind === "new-food" && l.quantityStatus !== "to-taste") usedBy.set(l.use.foodId, [...(usedBy.get(l.use.foodId) ?? []), l.index]);
  const newFoodList: RecipeNewFood[] = [...newFoods.entries()].filter(([id]) => usedBy.has(id)).map(([id, n]) => {
    const subject: ProposalSubject = Object.freeze({ kind: "food", id });
    const proposal: NewFoodProposal = Object.freeze({ id: proposalId(subject, "new"), subject, from: "text", input: n.input, origin: origin.value, confidence, reason: null, dropped: Object.freeze([]) });
    return Object.freeze({ proposal, lines: Object.freeze(usedBy.get(id) ?? []), basisFrom: n.basisFrom });
  });
  const estimatedFields: ("name" | "servings" | "timeMinutes")[] = [];
  if (nameRead !== "" && reading.title?.state === "estimated") estimatedFields.push("name");
  if (options.servings === undefined && servings !== null && reading.servings?.state === "estimated") estimatedFields.push("servings");
  if (timeMinutes !== null && reading.timeMinutes?.state === "estimated") estimatedFields.push("timeMinutes");

  return ok(Object.freeze({
    id: `recipe:${options.recipeId}:new`,
    recipeId: options.recipeId,
    status: allBlockers.length === 0 ? "ready" : "incomplete",
    blockers: allBlockers,
    draft,
    lines: Object.freeze(lines),
    newFoods: Object.freeze(newFoodList),
    toTaste: Object.freeze(toTaste),
    estimated: Object.freeze({ fields: Object.freeze(estimatedFields), lines: Object.freeze(lines.filter((l) => l.state === "estimated").map((l) => l.index)) }),
    omitted: Object.freeze({ ingredients: reading.omitted?.ingredients ?? 0, steps: (reading.omitted?.steps ?? 0) + (reading.steps.length > RECIPE_READING_LIMITS.steps ? reading.steps.length - RECIPE_READING_LIMITS.steps : 0) }),
    recipe,
    origin: origin.value,
    confidence,
    reason,
  }));
}

/**
 * What to save once the athlete confirms the review: the new foods the recipe uses (unconfirmed AI estimates with no
 * values) and the recipe. Refused while anything blocks: an incomplete import is never saved half-way.
 */
export function acceptRecipeImport(proposal: RecipeImportProposal): Result<Readonly<{ recipe: Recipe; foods: readonly Food[] }>, RecipeImportError> {
  if (proposal.status !== "ready" || proposal.recipe === null) return fail("not-ready", "the recipe still has parts to define");
  const foods: Food[] = [];
  for (const n of proposal.newFoods) {
    const made = createFood(n.proposal.input);
    if (!made.ok) return fail("invalid-food", `the new food «${n.proposal.input.name}» cannot be built (${made.error})`);
    foods.push(made.value);
  }
  return ok(Object.freeze({ recipe: proposal.recipe, foods: Object.freeze(foods) }));
}

// ---------------------------------------------------------------- a link to a recipe page

/** A web address that may hold a recipe, recognized by its form only: nothing is fetched and nothing in it is trusted. */
export type RecipeSource = Readonly<{
  /** The address to fetch: scheme and host in lowercase, no fragment, no tracking parameters, default port dropped. */
  url: string;
  scheme: "https" | "http";
  host: string;
  path: string;
}>;

export type RecipeUrlError = "empty" | "too-long" | "not-a-url" | "unsupported-scheme" | "credentials" | "invalid-host" | "ip-address" | "unsupported-port";

const MAX_URL = 2_048;
const URL_IN_TEXT = /https?:\/\/[^\s<>"]+/i;
const TRACKING = /^(?:utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|_ga|ref_src)$/i;
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TOP_LEVEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
/** Characters no address carries as such: controls, spaces and the ones a browser always escapes. */
function unsafe(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 32 || code === 127 || '<>"\\^`{|}'.includes(ch)) return true;
  }
  return false;
}

/**
 * The address of a recipe page from what the athlete pastes or shares: an address alone, with or without `https://`,
 * or the first `http(s)` address inside a shared text. Only public web hosts: other schemes (`javascript:`, `data:`,
 * `file:`), user names and passwords in the address, IP addresses, `localhost` and ports other than 80/443 are refused,
 * because whoever fetches the page must not be pointed at the device or a private network. Reading the page is the
 * job of the caller that has the network, and what the page says is data.
 */
export function recipeSourceFromUrl(text: string): Result<RecipeSource, RecipeUrlError> {
  const t = typeof text === "string" ? text.trim() : "";
  if (t === "") return err("empty");
  if (t.length > MAX_URL) return err("too-long");
  let candidate = t;
  if (/\s/.test(t)) {
    const found = URL_IN_TEXT.exec(t);
    if (found === null) return err("not-a-url");
    candidate = found[0].replace(/[).,;:!?»'\]]+$/, "");
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(candidate);
  let rest: string;
  let kind: "https" | "http";
  if (scheme !== null && !/^[a-z0-9.-]+:\d+(?:[/?#]|$)/i.test(candidate)) {
    const name = (scheme[1] ?? "").toLowerCase();
    if (name !== "https" && name !== "http") return err("unsupported-scheme");
    if (!candidate.slice(scheme[0].length).startsWith("//")) return err("not-a-url");
    kind = name;
    rest = candidate.slice(scheme[0].length + 2);
  } else {
    kind = "https";
    rest = candidate.startsWith("//") ? candidate.slice(2) : candidate;
  }
  const end = rest.search(/[/?#]/);
  const authority = end < 0 ? rest : rest.slice(0, end);
  const tail = end < 0 ? "" : rest.slice(end);
  if (authority.includes("@")) return err("credentials");
  if (authority.startsWith("[")) return err("ip-address");
  const colon = authority.lastIndexOf(":");
  const host = (colon < 0 ? authority : authority.slice(0, colon)).toLowerCase().replace(/\.$/, "");
  const port = colon < 0 ? null : authority.slice(colon + 1);
  if (port !== null && port !== "" && port !== "80" && port !== "443") return err(/^\d+$/.test(port) ? "unsupported-port" : "invalid-host");
  if (/^\d+(?:\.\d+){3}$/.test(host) || /^\d+$/.test(host)) return err("ip-address");
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !TOP_LEVEL.test(labels[labels.length - 1] ?? "")) return err("invalid-host");
  const withoutFragment = tail.split("#")[0] ?? "";
  if (unsafe(withoutFragment)) return err("not-a-url");
  const q = withoutFragment.indexOf("?");
  const path = (q < 0 ? withoutFragment : withoutFragment.slice(0, q)) || "/";
  const query = q < 0 ? "" : withoutFragment.slice(q + 1);
  const kept = query.split("&").filter((pair) => pair !== "" && !TRACKING.test(pair.split("=")[0] ?? ""));
  const url = `${kind}://${host}${path}${kept.length === 0 ? "" : `?${kept.join("&")}`}`;
  if (url.length > MAX_URL) return err("too-long");
  return ok(Object.freeze({ url, scheme: kind, host, path }));
}
