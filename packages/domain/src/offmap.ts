import { NUTRI_SCORE_GRADES, createFood, isOffImageUrl, type Food, type FoodError, type FoodInput, type FoodPhotoInput, type NutriScoreGrade } from "./food";
import { netCarbs, type NutrientKey } from "./nutrition";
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
  /** `carbohydrates`: by definition of Open Food Facts without the fibre, but see `carbsAndDoubt`. */
  carbs: number | null;
  /** `carbohydrates-total`: the total of US and Canadian labels, WITH the fibre inside. Absent or `null`: not stated. */
  carbsTotal?: number | null | undefined;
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
  /** `countries_tags`: where the product is sold (`en:united-states`). `null` or absent: not stated. */
  countries?: readonly string[] | null | undefined;
  /**
   * `nutriscore_grade` as Open Food Facts sent it, trimmed and lower-cased («a» to «e», «unknown», «not-applicable», or
   * anything else it may invent). `null` or absent: the field was not there. The domain decides what is a letter.
   */
  nutriScoreGrade?: string | null | undefined;
  /** `nova_group` (1 to 4) as Open Food Facts states it; `null` or absent: not stated. Never worked out here. */
  novaGroup?: 1 | 2 | 3 | 4 | null | undefined;
  /** `additives_tags` as sent (`en:e330`): a list of what the product declares, with no judgement on it. `null` or absent: not stated. */
  additives?: readonly string[] | null | undefined;
  /** The picture addresses as sent (not yet checked); `null` or absent: the product has no picture. */
  images?: OffImages | null | undefined;
}>;

/** `image_front_small_url`, `image_front_url` and `image_url` of a product, each `null` when missing. */
export type OffImages = Readonly<{ frontSmall: string | null; front: string | null; image: string | null }>;

/** Something the product sent that was not used because it is not usable (a made-up Nutri-Score letter, a picture address that is not an Open Food Facts one). Absent is not ignored: nothing was sent. */
export type OffIgnored = "nutri-score" | "photo";

/**
 * A value Sinew worked out instead of reading it, or one it could not make certain; the screen says so. `carbs-net-of-fibre`: the label's
 * total minus its fibre. `carbs-net-unknown`: only the total is known (its fibre is not, or does not add up), so nothing was taken away.
 * `carbs-may-include-fibre`: sold only where labels count the fibre in, and the product does not say which figure it gives.
 */
export const OFF_DERIVED = ["kcal-from-kj", "salt-from-sodium", "carbs-net-of-fibre", "carbs-net-unknown", "carbs-may-include-fibre"] as const;
export type OffDerived = (typeof OFF_DERIVED)[number];

export type OffImport = Readonly<{
  input: FoodInput;
  /** Values computed from another one the product gave (never the case for a value the product states). */
  derived: readonly OffDerived[];
  /** Nutrients the product gave but that cannot be right (negative, not a number): left unknown. */
  discarded: readonly NutrientKey[];
  /** Extras the product sent that were left out because they cannot be right; the letter and the picture are simply missing from `input`. */
  ignored: readonly OffIgnored[];
  /** What one serving weighs, when OFF says. It is never imported on its own: the preview offers it as the size of one piece and the person chooses (SNW-333). */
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

const NO_LETTER = new Set(["", "unknown", "not-applicable"]);

/** The letter of `nutriscore_grade`: «a» to «e» in any case; «unknown» and «not-applicable» are honest «no letter»; anything else is dropped and reported. */
function gradeOf(raw: string | null | undefined): Readonly<{ grade: NutriScoreGrade | null; ignored: boolean }> {
  if (raw === undefined || raw === null) return { grade: null, ignored: false };
  const text = raw.trim().toLowerCase();
  const grade = NUTRI_SCORE_GRADES.find((g) => g === text);
  if (grade !== undefined) return { grade, ignored: false };
  return { grade: null, ignored: !NO_LETTER.has(text) };
}

/** The small front picture is the one lists show; a larger one is kept next to it when there is one. Only Open Food Facts addresses count. */
function photoOf(images: OffImages | null | undefined): Readonly<{ photo: FoodPhotoInput | null; ignored: boolean }> {
  if (images === undefined || images === null) return { photo: null, ignored: false };
  const given = [images.frontSmall, images.front, images.image].filter((u): u is string => u !== null && u !== "");
  if (given.length === 0) return { photo: null, ignored: false };
  const url = [images.frontSmall, images.front, images.image].find(isOffImageUrl);
  if (url === undefined) return { photo: null, ignored: true };
  const large = url === images.frontSmall ? [images.front, images.image].find((u) => u !== url && isOffImageUrl(u)) : undefined;
  return { photo: { source: "open-food-facts", url, largeUrl: large ?? null }, ignored: false };
}

/** Two figures of the same label this close are the same figure (Open Food Facts uses the same margin in its own checks). */
const SAME_GRAMS = 0.1;
/** Sugars may exceed the net carbohydrates by the rounding of the label, not by more. */
const LABEL_ROUNDING = 0.5;
/** The countries whose label table in Open Food Facts has the total (with fibre) in place of the net carbohydrates. */
const FIBRE_INSIDE_COUNTRIES: ReadonlySet<string> = new Set(["en:united-states", "en:canada", "en:hong-kong", "en:japan"]);

/**
 * The carbohydrates without fibre, and what has to be said about them. Open Food Facts has two fields: `carbohydrates` (no fibre) and
 * `carbohydrates-total` (US label, fibre inside). The second exists only since 15/4/2025 and older US products were never moved: they
 * still have the label's TOTAL in the first one, sometimes in both. So:
 * - a total and a smaller net: the net is what it says it is;
 * - a total alone, or the same figure in both: fibre is taken away when it is known and adds up, else the total stays and the doubt is declared;
 * - no total, but a product sold only where labels count fibre in: nothing proves it (a European label may be behind it), so nothing is taken away and the doubt is declared.
 */
function carbsAndDoubt(stated: number | null, total: number | null, fibre: number | null, sugars: number | null, countries: readonly string[]): Readonly<{ carbs: number | null; note: OffDerived | null }> {
  if (total === null) {
    const doubtful = stated !== null && stated > 0 && fibre !== 0 && countries.length > 0 && countries.every((c) => FIBRE_INSIDE_COUNTRIES.has(c));
    return { carbs: stated, note: doubtful ? "carbs-may-include-fibre" : null };
  }
  if (stated !== null && stated < total - SAME_GRAMS) return { carbs: stated, note: null };
  if (total === 0 || fibre === 0) return { carbs: total, note: null };
  if (fibre === null || fibre > total + SAME_GRAMS) return { carbs: total, note: "carbs-net-unknown" };
  const net = netCarbs(total, fibre);
  return sugars !== null && sugars > net + LABEL_ROUNDING ? { carbs: total, note: "carbs-net-unknown" } : { carbs: net, note: "carbs-net-of-fibre" };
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

  const fibre = read(n.fibre, "fibre");
  const sugars = read(n.sugars, "sugars");
  const total = n.carbsTotal ?? null;
  const usableTotal = isUsable(total) ? total : null;
  const { carbs, note } = carbsAndDoubt(usableTotal === null ? read(n.carbs, "carbs") : isUsable(n.carbs) ? n.carbs : null, usableTotal, fibre, sugars, product.countries ?? []);
  if (note !== null) derived.push(note);
  if (carbs === null && total !== null && !discarded.includes("carbs")) discarded.push("carbs");

  const per100: Record<NutrientKey, number | null> = {
    kcal,
    protein: read(n.protein, "protein"),
    carbs,
    fat: read(n.fat, "fat"),
    fibre,
    sugars,
    saturated: read(n.saturated, "saturated"),
    salt,
  };
  // OFF is a crowd-sourced database: a food is "confirmed" only when the four mandatory values are there.
  const complete = per100.kcal !== null && per100.protein !== null && per100.carbs !== null && per100.fat !== null;

  const letter = gradeOf(product.nutriScoreGrade);
  const picture = photoOf(product.images);
  const ignored: OffIgnored[] = [];
  if (letter.ignored) ignored.push("nutri-score");
  if (picture.ignored) ignored.push("photo");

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
    // The letter is tied to the values it was read with: if they are edited later, the screen can tell.
    ...(letter.grade === null ? {} : { nutriScore: { grade: letter.grade, source: "open-food-facts" as const, readFrom: { basis: product.basis, per100 } } }),
    ...(picture.photo === null ? {} : { photo: picture.photo }),
  };
  return ok({ input, derived, discarded, ignored, servingSize: sizeOf(product.servingAmount, product.basis) });
}

export type ImportedFood = Readonly<{ food: Food } & Omit<OffImport, "input">>;

/** `offToFoodInput` followed by `createFood`: implausible values (macros above 100 g, energy above 900 kcal) are refused as a whole. */
export function importOffProduct(product: OffProduct, id: string): Result<ImportedFood, OffMapError> {
  const mapped = offToFoodInput(product, id);
  if (!mapped.ok) return mapped;
  const made = createFood(mapped.value.input);
  if (!made.ok) return err(made.error);
  return ok({ food: made.value, derived: mapped.value.derived, discarded: mapped.value.discarded, ignored: mapped.value.ignored, servingSize: mapped.value.servingSize });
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
