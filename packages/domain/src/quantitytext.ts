import { amountInBasis, type Food } from "./food";
import { convertQuantity, createQuantity, scaleQuantity, type Quantity, type Unit } from "./quantity";
import { err, ok, type Result } from "./result";

export type QuantityTextErrorCode =
  | "empty"
  | "too-long"
  | "negative-amount"
  | "range-not-allowed"
  | "invalid-number"
  | "ambiguous-number"
  | "invalid-multiplication"
  | "unit-required"
  | "unknown-unit"
  | "unsupported-unit"
  | "not-convertible"
  | "out-of-range";

/** `code` is for translation and logic; `message` is one plain line for logs and fallbacks. */
export type QuantityTextError = Readonly<{ code: QuantityTextErrorCode; message: string }>;

export type QuantityTextContext = Readonly<{
  /** The unit the caller applies to a bare number («2»). Without it, a bare number is an error: never guessed. */
  defaultUnit?: Unit;
  /** If given, the result must be convertible to the food's basis with the sizes the food declares. */
  food?: Food;
}>;

/** Longest text looked at; anything longer is not a quantity. */
export const MAX_QUANTITY_TEXT = 100;

/**
 * Largest quantity a person can type, in the base of its unit (g, ml, piece, pack): 1000 kg, 1000 l, a million
 * pieces or packs (audit B6). Far above any pantry or recipe, far below amounts that only a typo produces
 * («999999999999999999999999 g»). It bounds what is TYPED only: `createQuantity` keeps accepting any finite
 * amount, since totals computed over years of data and records already stored must stay representable.
 */
export const MAX_TYPED_QUANTITY = 1_000_000;

/** The base each unit is measured in for `MAX_TYPED_QUANTITY`. */
const BASE_OF: Readonly<Record<Unit, Unit>> = { g: "g", kg: "g", ml: "ml", l: "ml", piece: "piece", pack: "pack" };

function withinTypedLimit(quantity: Quantity): boolean {
  const base = convertQuantity(quantity, BASE_OF[quantity.unit]);
  return base.ok && base.value.amount <= MAX_TYPED_QUANTITY;
}

const fail = (code: QuantityTextErrorCode, message: string): Result<never, QuantityTextError> => err({ code, message });

/** A text unit resolves to a domain unit and a factor (`cl` and `dl` are exact metric multiples of `ml`). */
type UnitAlias = Readonly<{ unit: Unit; factor: number }>;

const ALIASES: Readonly<Record<string, UnitAlias>> = Object.fromEntries(
  (
    [
      [{ unit: "g", factor: 1 }, ["g", "gr", "grammo", "grammi", "gram", "grams"]],
      [{ unit: "g", factor: 1000 }, ["kg", "kgs", "kilo", "kili", "chilo", "chili", "chilogrammo", "chilogrammi", "kilogram", "kilograms"]],
      [{ unit: "ml", factor: 1 }, ["ml", "millilitro", "millilitri", "milliliter", "milliliters", "millilitre", "millilitres"]],
      [{ unit: "ml", factor: 10 }, ["cl", "centilitro", "centilitri", "centiliter", "centiliters", "centilitre", "centilitres"]],
      [{ unit: "ml", factor: 100 }, ["dl", "decilitro", "decilitri", "deciliter", "deciliters", "decilitre", "decilitres"]],
      [{ unit: "ml", factor: 1000 }, ["l", "lt", "litro", "litri", "liter", "liters", "litre", "litres"]],
      [{ unit: "piece", factor: 1 }, ["pz", "pezzo", "pezzi", "pc", "pcs", "piece", "pieces"]],
      [{ unit: "pack", factor: 1 }, ["conf", "confezione", "confezioni", "pack", "packs"]],
    ] as const
  ).flatMap(([alias, names]) => names.map((name) => [name, alias] as const)),
);

/** Kilograms and litres keep their own domain unit (the athlete typed «1 kg», not «1000 g»). */
const OWN_UNIT: Readonly<Record<string, Unit>> = { kg: "kg", kgs: "kg", kilo: "kg", kili: "kg", chilo: "kg", chili: "kg", chilogrammo: "kg", chilogrammi: "kg", kilogram: "kg", kilograms: "kg", l: "l", lt: "l", litro: "l", litri: "l", liter: "l", liters: "l", litre: "l", litres: "l" };

/** Real measures the quantity model does not have: said so, not silently converted. */
const UNSUPPORTED = new Set(["cucchiaio", "cucchiai", "cucchiaino", "cucchiaini", "tbsp", "tsp", "tablespoon", "tablespoons", "teaspoon", "teaspoons", "spoon", "spoons", "etto", "etti", "oz", "lb", "lbs"]);

const WORDS: Readonly<Record<string, number>> = { mezzo: 0.5, mezza: 0.5, half: 0.5, un: 1, uno: 1, una: 1, one: 1, a: 1, an: 1 };

const VULGAR: Readonly<Record<string, string>> = {
  "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5",
  "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[½¼¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (c) => ` ${VULGAR[c] ?? c} `)
    .replace(/[⁄∕]/g, "/")
    .replace(/×/g, "x")
    .replace(/\s+/g, " ")
    .trim();
}

type Amount = Readonly<{ value: number; rest: string }>;

function readAmount(s: string): Result<Amount, QuantityTextError> {
  const mixed = /^(\d+) (\d+)\/(\d+)(?!\d)/.exec(s);
  if (mixed !== null) {
    const [whole, num, den] = [Number(mixed[1]), Number(mixed[2]), Number(mixed[3])];
    if (den === 0 || num >= den) return fail("invalid-number", "A mixed number needs a proper fraction, like 1 1/2.");
    return ok({ value: whole + num / den, rest: s.slice(mixed[0].length).trim() });
  }
  const fraction = /^(\d+)\/(\d+)(?!\d)/.exec(s);
  if (fraction !== null) {
    const [num, den] = [Number(fraction[1]), Number(fraction[2])];
    if (den === 0) return fail("invalid-number", "A fraction cannot have 0 as denominator.");
    return ok({ value: num / den, rest: s.slice(fraction[0].length).trim() });
  }
  const decimal = /^(\d+)?([.,]\d+)?/.exec(s);
  if (decimal !== null && decimal[0] !== "") {
    const [token, whole, fractional] = [decimal[0], decimal[1] ?? "", decimal[2] ?? ""];
    if (fractional.length === 4 && whole !== "" && Number(whole) !== 0) {
      return fail("ambiguous-number", "Thousands separators are ambiguous: write 1000, or 1.5 with a decimal.");
    }
    const rest = s.slice(token.length);
    if (/^[.,]?\d/.test(rest) || /^[.,]\s*\d/.test(rest)) return fail("invalid-number", "Too many separators in the number.");
    return ok({ value: Number(token.replace(",", ".")), rest: rest.trim() });
  }
  const word = /^([a-z]+)(?![a-z])/.exec(s);
  const wordValue = word === null ? undefined : WORDS[word[1] ?? ""];
  if (word !== null && wordValue !== undefined) return ok({ value: wordValue, rest: s.slice(word[0].length).trim() });
  return fail("invalid-number", "Start with a number, like 150 g or 1/2 pack.");
}

function readUnit(rest: string, context: QuantityTextContext): Result<UnitAlias, QuantityTextError> {
  if (rest === "") {
    if (context.defaultUnit === undefined) return fail("unit-required", "Add a unit, like g, ml or pz.");
    return ok({ unit: context.defaultUnit, factor: 1 });
  }
  if (/^[x*]/.test(rest)) return fail("invalid-multiplication", "Write the count first, like 2 x 125 g.");
  const name = rest.endsWith(".") ? rest.slice(0, -1) : rest;
  if (UNSUPPORTED.has(name)) return fail("unsupported-unit", `«${name}» is not a unit here: use grams or millilitres.`);
  const alias = Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined;
  if (alias === undefined) return fail("unknown-unit", `Unknown unit «${name.slice(0, 20)}».`);
  const own = Object.hasOwn(OWN_UNIT, name) ? OWN_UNIT[name] : undefined;
  return ok(own === undefined ? alias : { unit: own, factor: 1 });
}

function parseTerm(s: string, context: QuantityTextContext): Result<Quantity, QuantityTextError> {
  const amount = readAmount(s);
  if (!amount.ok) return amount;
  const unit = readUnit(amount.value.rest, context);
  if (!unit.ok) return unit;
  const made = createQuantity(amount.value.value * unit.value.factor, unit.value.unit);
  return made.ok ? ok(made.value) : fail("out-of-range", "This amount is out of range.");
}

/**
 * Reads what the athlete types in a quantity field: «150», «1,5 kg», «½ conf», «1 1/2 l», «mezzo litro», «2 x 125 g».
 * A bare number takes `context.defaultUnit` or fails with `unit-required`; nothing is guessed. Empty text is an error, never 0.
 */
export function parseQuantityText(text: string, context: QuantityTextContext = {}): Result<Quantity, QuantityTextError> {
  const trimmed = text.trim();
  if (trimmed === "") return fail("empty", "Type a quantity.");
  if (trimmed.length > MAX_QUANTITY_TEXT) return fail("too-long", "This is too long to be a quantity.");
  const s = normalize(trimmed);
  if (/^[-−–—]/.test(s)) return fail("negative-amount", "A quantity cannot be negative.");
  if (/[-−–—]/.test(s) || /\d\s*(?:a|to)\s*\d/.test(s) || /^(?:da|from|tra|between)\b/.test(s)) {
    return fail("range-not-allowed", "Type one quantity, not a range.");
  }
  const product = /^(\d+)\s*[x*]\s*(.+)$/.exec(s);
  let result: Result<Quantity, QuantityTextError>;
  if (product !== null) {
    const count = Number(product[1]);
    const term = parseTerm(product[2] ?? "", context);
    if (count < 1) return fail("invalid-multiplication", "The count in front of x must be at least 1.");
    if (!term.ok) return term;
    const scaled = scaleQuantity(term.value, count);
    result = scaled.ok ? ok(scaled.value) : fail("out-of-range", "This amount is out of range.");
  } else {
    result = parseTerm(s, context);
  }
  if (result.ok && !withinTypedLimit(result.value)) return fail("out-of-range", "This amount is too large: at most 1000 kg, 1000 l or 1000000 pieces.");
  if (!result.ok || context.food === undefined) return result;
  return amountInBasis(context.food, result.value).ok
    ? result
    : fail("not-convertible", "This unit cannot be turned into the food's grams or millilitres: its size is not declared.");
}

const LABELS: Readonly<Record<Unit, string>> = { g: "g", kg: "kg", ml: "ml", l: "l", piece: "pz", pack: "conf" };

/**
 * The text that `parseQuantityText` reads back to the same quantity. Amounts written with an exponent are refused.
 * Exactly three decimals after a non-zero whole part («1,125») would read as a thousands separator, so they get a
 * fourth, zero decimal («1,1250 kg», audit B2): same unit, same amount, no ambiguity.
 */
export function formatQuantityText(quantity: Quantity, separator: "," | "." = ","): Result<string, "unrepresentable"> {
  const plain = String(quantity.amount);
  if (!/^\d+(\.\d+)?$/.test(plain)) return err("unrepresentable");
  const digits = /^[1-9]\d*\.\d{3}$/.test(plain) ? `${plain}0` : plain;
  return ok(`${separator === "," ? digits.replace(".", ",") : digits} ${LABELS[quantity.unit]}`);
}

const BIG_UNIT: Readonly<Record<"g" | "ml", Unit>> = { g: "kg", ml: "l" };

/** Units worth offering for a food, most natural first: pack, then piece (only if the food declares them), then its basis. */
export function suggestUnits(food: Food): readonly Unit[] {
  return [
    ...(food.packSize === null ? [] : (["pack"] as const)),
    ...(food.pieceSize === null ? [] : (["piece"] as const)),
    food.basis,
    BIG_UNIT[food.basis],
  ];
}
