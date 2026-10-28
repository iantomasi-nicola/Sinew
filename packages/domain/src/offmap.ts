import { createFood, type Food, type FoodError, type FoodInput } from "./food";
import type { NutrientKey } from "./nutrition";
import { createQuantity, type Quantity } from "./quantity";
import { err, ok, type Result } from "./result";

/**
 * The pure half of the Open Food Facts import: an already parsed product becomes a food of the domain, and a new
 * food is compared with the ones the person already has. No network, no clock, no storage. What OFF sends over the
 * wire is validated and normalised by `@sinew/data` before it gets here.
 */

// ---------------------------------------------------------------- barcode

export type BarcodeError = "not-digits" | "bad-length" | "bad-check-digit";

/** GS1 check digit: weights 3, 1, 3, ... from the digit next to the check digit, going left. */
function checkDigitOk(digits: string): boolean {
  let sum = 0;
  let weight = 3;
  for (let i = digits.length - 2; i >= 0; i--) {
    sum += Number(digits.charAt(i)) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10 === Number(digits.charAt(digits.length - 1));
}

/**
 * One spelling per product: EAN-8 stays 8 digits, UPC-A (12) and shorter codes whose leading zeros were dropped
 * (OFF does that) become EAN-13, a GTIN-14 with a leading zero becomes EAN-13. Spaces and hyphens are ignored.
 * The check digit must be right: a mistyped or misread code is refused, never "fixed".
 */
export function normalizeBarcode(raw: string): Result<string, BarcodeError> {
  const compact = raw.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(compact)) return err("not-digits");
  let digits: string;
  if (compact.length === 8) digits = compact;
  else if (compact.length >= 9 && compact.length <= 13) digits = compact.padStart(13, "0");
  else if (compact.length === 14) digits = compact.startsWith("0") ? compact.slice(1) : compact;
  else return err("bad-length");
  return checkDigitOk(digits) ? ok(digits) : err("bad-check-digit");
}

// ---------------------------------------------------------------- the parsed product

/** Per 100 g (or 100 ml) as Open Food Facts states them. `null` is "the product does not say". Sodium and salt in grams, energy in kcal and kJ. */
export type OffNutrients = Readonly<{
  energyKcal: number | null;
  energyKj: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fibre: number | null;
  sugars: number | null;
  saturated: number | null;
  salt: number | null;
  sodium: number | null;
}>;

/** A product of Open Food Facts after parsing: plain values, no unit strings. Sizes are in the basis unit (g or ml). */
export type OffProduct = Readonly<{
  code: string;
  name: string | null;
  brand: string | null;
  basis: "g" | "ml";
  nutrients: OffNutrients;
  servingAmount: number | null;
  packAmount: number | null;
}>;

/** A value Sinew worked out instead of reading it; the screen says so. */
export type OffDerived = "kcal-from-kj" | "salt-from-sodium";

export type OffImport = Readonly<{
  input: FoodInput;
  /** Values computed from another one the product gave (never the case for a value the product states). */
  derived: readonly OffDerived[];
  /** Nutrients the product gave but that cannot be right (negative, not a number): left unknown. */
  discarded: readonly NutrientKey[];
  /** What one serving weighs, when OFF says. Food has no field for it yet: the screen may offer it as a portion. */
  servingSize: Quantity | null;
}>;

export type OffMapError = "missing-name" | FoodError;

const KJ_PER_KCAL = 4.184;
/** Salt = sodium x 2.5 (sodium is 40 % of the mass of table salt, 2.54 exactly; 2.5 is the figure printed on labels). */
const SALT_PER_SODIUM = 2.5;
const MAX_NAME_LENGTH = 120;

const roundTo = (value: number, digits: number): number => Number(value.toFixed(digits));

/** kcal from kJ (1 kcal = 4.184 kJ), to one decimal: the only way Sinew turns a stated kJ value into kcal. */
export function kcalFromKj(kj: number): number {
  return roundTo(kj / KJ_PER_KCAL, 1);
}
const isUsable = (v: number | null): v is number => v !== null && Number.isFinite(v) && v >= 0;

function sizeOf(amount: number | null, basis: "g" | "ml"): Quantity | null {
  if (amount === null || !Number.isFinite(amount) || amount <= 0) return null;
  const made = createQuantity(amount, basis);
  return made.ok ? made.value : null;
}

/**
 * The input for `createFood`. An absent nutrient stays `null`: unknown is not zero, and nothing is estimated from
 * the other macros. Energy is converted from kJ only when kcal is missing; salt comes from sodium only when salt is.
 */
export function offToFoodInput(product: OffProduct, id: string): Result<OffImport, OffMapError> {
  const name = (product.name ?? "").trim().slice(0, MAX_NAME_LENGTH).trim();
  if (name === "") return err("missing-name");
  const barcode = normalizeBarcode(product.code);
  if (!barcode.ok) return err("invalid-barcode");

  const n = product.nutrients;
  const discarded: NutrientKey[] = [];
  const derived: OffDerived[] = [];
  const read = (v: number | null, key: NutrientKey): number | null => {
    if (v === null) return null;
    if (isUsable(v)) return v;
    if (!discarded.includes(key)) discarded.push(key);
    return null;
  };

  let kcal = read(n.energyKcal, "kcal");
  if (kcal === null) {
    const kj = isUsable(n.energyKj) ? n.energyKj : null;
    if (kj !== null) {
      kcal = kcalFromKj(kj);
      derived.push("kcal-from-kj");
    } else if (n.energyKj !== null && !discarded.includes("kcal")) {
      discarded.push("kcal");
    }
  }
  let salt = read(n.salt, "salt");
  if (salt === null && isUsable(n.sodium)) {
    salt = roundTo(n.sodium * SALT_PER_SODIUM, 3);
    derived.push("salt-from-sodium");
  } else if (salt === null && n.sodium !== null && !discarded.includes("salt")) {
    discarded.push("salt");
  }

  const per100: Record<NutrientKey, number | null> = {
    kcal,
    protein: read(n.protein, "protein"),
    carbs: read(n.carbs, "carbs"),
    fat: read(n.fat, "fat"),
    fibre: read(n.fibre, "fibre"),
    sugars: read(n.sugars, "sugars"),
    saturated: read(n.saturated, "saturated"),
    salt,
  };
  // OFF is a crowd-sourced database: a food is "confirmed" only when the four mandatory values are there.
  const complete = per100.kcal !== null && per100.protein !== null && per100.carbs !== null && per100.fat !== null;

  const input: FoodInput = {
    id,
    name,
    brand: product.brand,
    basis: product.basis,
    per100,
    barcode: barcode.value,
    source: "open-food-facts",
    confirmed: complete,
    packSize: sizeOf(product.packAmount, product.basis),
  };
  return ok({ input, derived, discarded, servingSize: sizeOf(product.servingAmount, product.basis) });
}

export type ImportedFood = Readonly<{ food: Food } & Omit<OffImport, "input">>;

/** `offToFoodInput` followed by `createFood`: implausible values (macros above 100 g, energy above 900 kcal) are refused as a whole. */
export function importOffProduct(product: OffProduct, id: string): Result<ImportedFood, OffMapError> {
  const mapped = offToFoodInput(product, id);
  if (!mapped.ok) return mapped;
  const made = createFood(mapped.value.input);
  if (!made.ok) return err(made.error);
  return ok({ food: made.value, derived: mapped.value.derived, discarded: mapped.value.discarded, servingSize: mapped.value.servingSize });
}

// ---------------------------------------------------------------- duplicates

/**
 * Text as a person would compare it: lower case, no accents, no punctuation, single spaces.
 * Letters and digits of every script are kept.
 */
export function normalizeName(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** The same words in any order give the same key ("Pasta integrale" and "integrale, pasta"). */
const nameKey = (text: string): string => normalizeName(text).split(" ").filter((w) => w !== "").sort().join(" ");

export type DuplicateReason = "same-barcode" | "same-name-and-brand" | "same-values-and-brand" | "same-name-brand-missing";

export type DuplicateCandidate = Pick<Food, "id" | "name" | "brand" | "barcode" | "basis" | "per100">;

export type DuplicateMatch = Readonly<{ food: Food; reasons: readonly DuplicateReason[] }>;

const KCAL_TOLERANCE = 1.5;
const MACRO_TOLERANCE = 0.3;
const within = (a: number | null, b: number | null, tolerance: number): boolean => a !== null && b !== null && (a > b ? a - b : b - a) <= tolerance;

function sameBarcode(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  const na = normalizeBarcode(a);
  const nb = normalizeBarcode(b);
  return na.ok && nb.ok ? na.value === nb.value : a === b;
}

/**
 * Foods the person already has that may be the candidate: same barcode, same name and brand, or the same four
 * values with the same brand. Only a list with the reasons: merging is always the person's choice.
 */
export function findDuplicates(candidate: DuplicateCandidate, existing: readonly Food[]): readonly DuplicateMatch[] {
  const key = nameKey(candidate.name);
  const brand = candidate.brand === null ? "" : normalizeName(candidate.brand);
  const matches: DuplicateMatch[] = [];
  for (const food of existing) {
    if (food.id === candidate.id) continue;
    const reasons: DuplicateReason[] = [];
    if (sameBarcode(candidate.barcode, food.barcode)) reasons.push("same-barcode");
    const foodBrand = food.brand === null ? "" : normalizeName(food.brand);
    if (key !== "" && nameKey(food.name) === key && foodBrand === brand) reasons.push("same-name-and-brand");
    // The same name where only one side knows the brand (a typed «Pasta» and an imported «Barilla Pasta»): likely the same food.
    else if (key !== "" && nameKey(food.name) === key && (foodBrand === "") !== (brand === "")) reasons.push("same-name-brand-missing");
    const a = candidate.per100;
    const b = food.per100;
    if (
      brand !== "" && foodBrand === brand && food.basis === candidate.basis &&
      within(a.kcal, b.kcal, KCAL_TOLERANCE) && within(a.protein, b.protein, MACRO_TOLERANCE) &&
      within(a.carbs, b.carbs, MACRO_TOLERANCE) && within(a.fat, b.fat, MACRO_TOLERANCE)
    ) reasons.push("same-values-and-brand");
    if (reasons.length > 0) matches.push({ food, reasons });
  }
  return matches;
}
