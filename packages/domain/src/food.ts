import { isIsoDate, type IsoDate } from "./calendar";
import { convertQuantity, createConversion, createQuantity, type Conversion, type Quantity, type Unit } from "./quantity";
import { NUTRIENT_KEYS, scaleNutrients, type NutrientAmounts, type NutrientKey } from "./nutrition";
import { err, ok, type Result } from "./result";

/** Where the nutrition values of a food come from. A generated estimate is never presented as a label value. */
export const FOOD_SOURCES = ["user", "open-food-facts", "label", "ai-estimate", "reference"] as const;
export type FoodSource = (typeof FOOD_SOURCES)[number];

// ---------------------------------------------------------------- reference source

/** The reference databases the values of a food can be taken from. Only USDA FoodData Central for now. */
export const REFERENCE_PROVIDERS = ["usda-fdc"] as const;
export type ReferenceProvider = (typeof REFERENCE_PROVIDERS)[number];
/** Only laboratory analyses (Foundation) and reference tables (SR Legacy): never branded or survey data. */
export const REFERENCE_DATA_TYPES = ["Foundation", "SR Legacy"] as const;
export type ReferenceDataType = (typeof REFERENCE_DATA_TYPES)[number];

/**
 * The record of a reference database a food's values were taken from: a GENERIC food (not the athlete's brand). The
 * address of the page is derived from the id (`referenceUrl`), never stored, so it cannot point anywhere else.
 */
export type FoodReference = Readonly<{
  provider: ReferenceProvider;
  /** The record's number in the database (FoodData Central `fdcId`). */
  id: string;
  /** The record's own description, as the database words it (English). */
  name: string;
  dataType: ReferenceDataType;
  /** The day the values were read. */
  accessedAt: IsoDate;
}>;

export type FoodReferenceInput = FoodReference;

const MAX_REFERENCE_NAME = 200;

/** The page of the record in the database. */
export function referenceUrl(reference: Pick<FoodReference, "id">): string {
  return `https://fdc.nal.usda.gov/fdc-app.html#/food-details/${reference.id}/nutrients`;
}

function referenceOf(raw: FoodReferenceInput | null | undefined): Result<FoodReference | null, FoodError> {
  if (raw === undefined || raw === null) return ok(null);
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!(REFERENCE_PROVIDERS as readonly string[]).includes(raw.provider)) return err("invalid-reference");
  if (!(REFERENCE_DATA_TYPES as readonly string[]).includes(raw.dataType)) return err("invalid-reference");
  if (typeof raw.id !== "string" || !/^\d{1,12}$/.test(raw.id)) return err("invalid-reference");
  if (name === "" || name.length > MAX_REFERENCE_NAME) return err("invalid-reference");
  if (!isIsoDate(raw.accessedAt)) return err("invalid-reference");
  return ok(Object.freeze({ provider: raw.provider, id: raw.id, name, dataType: raw.dataType, accessedAt: raw.accessedAt }));
}

/** Supermarket aisles, the same ten as the old Engine; a food belongs to at most one. */
export const AISLES = ["produce", "meat", "fish", "dairy", "bakery", "pantry", "frozen", "snacks", "drinks", "other"] as const;
export type Aisle = (typeof AISLES)[number];
/** Who set the aisle: the athlete (never replaced silently) or a suggestion accepted from the AI. */
export const AISLE_SETTERS = ["user", "ai"] as const;
export type AisleSetter = (typeof AISLE_SETTERS)[number];

// ---------------------------------------------------------------- Nutri-Score

export const NUTRI_SCORE_GRADES = ["a", "b", "c", "d", "e"] as const;
export type NutriScoreGrade = (typeof NUTRI_SCORE_GRADES)[number];

/**
 * Who stated the letter. Never an AI estimate: a letter is read from Open Food Facts or typed by the person from the
 * pack, and a food whose letter nobody knows has no letter at all (unknown is not «C»).
 */
export const NUTRI_SCORE_SOURCES = ["open-food-facts", "user"] as const;
export type NutriScoreSource = (typeof NUTRI_SCORE_SOURCES)[number];

/** The values per 100 g (or 100 ml) a letter was read against: the fingerprint that tells later whether the letter still fits. */
export type NutriScoreBasis = Readonly<{ basis: "g" | "ml"; per100: NutrientAmounts }>;

export type NutriScore = Readonly<{
  grade: NutriScoreGrade;
  source: NutriScoreSource;
  /** The nutrients the letter refers to. If the food's values differ from these, the letter is stale (`nutriScoreIsStale`). */
  readFrom: NutriScoreBasis;
}>;

export type NutriScoreInput = Readonly<{
  grade: NutriScoreGrade;
  source: NutriScoreSource;
  /**
   * Required for `open-food-facts` (the values the letter was read with: the importer passes the ones it stored).
   * For `user` it defaults to the food's values at this moment. Carrying `food.nutriScore` over unchanged on an edit
   * keeps the original fingerprint, which is exactly what makes a later change of the values visible.
   */
  readFrom?: Readonly<{ basis: "g" | "ml"; per100: Partial<Record<NutrientKey, number | null>> }> | null;
}>;

// ---------------------------------------------------------------- photo of the product

export const MAX_PHOTO_URL_LENGTH = 300;
export const MAX_PHOTO_PATH_LENGTH = 200;
/** A thumbnail taken by the person: 256 KB at most (decision of the user: they are kept in the cloud too). */
export const MAX_PHOTO_BYTES = 262_144;
/**
 * The credit that goes with every Open Food Facts picture. Checked at the source on 26/12/2026: the terms of use
 * (world.openfoodfacts.org/terms-of-use) say the pictures are under Creative Commons Attribution ShareAlike and link
 * the 3.0 deed (creativecommons.org/licenses/by-sa/3.0).
 */
export const OFF_PHOTO_ATTRIBUTION = "Foto: Open Food Facts contributors, CC BY-SA 3.0";

export type FoodPhoto =
  | Readonly<{
      source: "open-food-facts";
      /** The picture shown in lists (the small one when Open Food Facts has it). */
      url: string;
      /** A larger picture of the same product, when there is one; null otherwise. */
      largeUrl: string | null;
      attribution: string;
    }>
  | Readonly<{
      source: "own";
      /** Where the thumbnail is in the storage: relative, no leading slash, no `..`. */
      path: string;
      /** Size of the thumbnail in bytes, 1 to 262144. */
      bytes: number;
      /** When the thumbnail was taken or replaced, epoch milliseconds. */
      updatedAt: number;
    }>;

/** The attribution is never an input: the domain writes it. A `FoodPhoto` is also a valid `FoodPhotoInput`. */
export type FoodPhotoInput =
  | Readonly<{ source: "open-food-facts"; url: string; largeUrl?: string | null }>
  | Readonly<{ source: "own"; path: string; bytes: number; updatedAt: number }>;

/**
 * `https://images.openfoodfacts.org` or `https://static.openfoodfacts.org` (the only hosts Open Food Facts serves its
 * pictures from) and then nothing, or a path, query or fragment of printable ASCII: no credentials, no port, no
 * backslash, no space. The host must end right where the path begins, so `images.openfoodfacts.org.example.com`
 * and `images.openfoodfacts.org@example.com` are not accepted.
 */
const OFF_IMAGE_URL = /^https:\/\/(?:images|static)\.openfoodfacts\.org(?:[/?#][!-[\]-~]*)?$/i;

/** True for an `https:` address on an Open Food Facts picture host, of bounded length. */
export function isOffImageUrl(url: unknown): url is string {
  return typeof url === "string" && url.length <= MAX_PHOTO_URL_LENGTH && OFF_IMAGE_URL.test(url);
}

const PHOTO_PATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** True for a storage path made of safe segments only: no leading slash, no empty, `.` or `..` segment, bounded length. */
export function isPhotoPath(path: unknown): path is string {
  if (typeof path !== "string" || path.length === 0 || path.length > MAX_PHOTO_PATH_LENGTH) return false;
  return PHOTO_PATH.test(path) && path.split("/").every((segment) => segment !== "." && segment !== "..");
}

// ---------------------------------------------------------------- role and portion in the plan

/** The roles of the old Engine in a meal: protein, carb, vegetable, fat, fruit, dairy, snack. */
export const FOOD_ROLES = ["P", "C", "V", "F", "R", "D", "S"] as const;
export type FoodRole = (typeof FOOD_ROLES)[number];

/**
 * The range of ONE portion of the food when the plan is filled automatically: both bounds in the same unit, the food's basis
 * (`g`/`ml`) or `piece`/`pack` (the food must then declare that size). A choice of the athlete, not a physiological number.
 */
export type FoodPortion = Readonly<{ min: Quantity; max: Quantity }>;

declare const foodBrand: unique symbol;

/** Values are per 100 g (basis `g`) or per 100 ml (basis `ml`). */
export type Food = Readonly<{
  id: string;
  name: string;
  brand: string | null;
  basis: "g" | "ml";
  per100: NutrientAmounts;
  barcode: string | null;
  source: FoodSource;
  /** False for a value that nobody has checked yet (an AI estimate, an incomplete import). */
  confirmed: boolean;
  /** What one piece weighs (or measures); null if it is not sold or counted by the piece. */
  pieceSize: Quantity | null;
  /** What one pack holds; null if the food has no usual pack. */
  packSize: Quantity | null;
  /** Optional free text from the athlete («homemade, 2 eggs, skimmed milk»): context for the AI, never changed by it. */
  description: string | null;
  /** The supermarket aisle; null if not set. */
  aisle: Aisle | null;
  /** Who set `aisle`; null exactly when `aisle` is null. */
  aisleBy: AisleSetter | null;
  /** The Nutri-Score letter and where it came from; null when nobody has stated one. */
  nutriScore: NutriScore | null;
  /** The picture of the product (a reference, never the image itself); null when there is none. */
  photo: FoodPhoto | null;
  /** The reference record the values were taken from; null when none. Present on every food whose `source` is `reference`. */
  reference: FoodReference | null;
  /** The role the food plays in a meal when the plan is filled towards the limits; null: the filling never uses it. */
  role: FoodRole | null;
  /** The range of one portion for that filling; null: not stated (the filling then says what it assumed). */
  portion: FoodPortion | null;
  [foodBrand]: true;
}>;

export type FoodInput = Readonly<{
  id: string;
  name: string;
  brand?: string | null;
  basis: "g" | "ml";
  per100: Partial<Record<NutrientKey, number | null>>;
  barcode?: string | null;
  source: FoodSource;
  confirmed?: boolean;
  pieceSize?: Quantity | null;
  packSize?: Quantity | null;
  description?: string | null;
  aisle?: Aisle | null;
  /** Defaults to `user` when an aisle is given. */
  aisleBy?: AisleSetter | null;
  /** Omitted or null: no letter. Never defaulted to a grade. */
  nutriScore?: NutriScoreInput | null;
  /** Omitted or null: no picture. */
  photo?: FoodPhotoInput | null;
  /** Omitted or null: none. Required when `source` is `reference`. */
  reference?: FoodReferenceInput | null;
  /** Omitted or null: no role (the food is not used to fill the plan). */
  role?: FoodRole | null;
  /** Omitted or null: no stated range. */
  portion?: FoodPortion | null;
}>;

export type FoodError =
  | "invalid-id"
  | "invalid-name"
  | "invalid-basis"
  | "invalid-source"
  | "invalid-nutrient"
  | "macros-exceed-100"
  | "invalid-barcode"
  | "invalid-size"
  | "invalid-aisle"
  | "invalid-description"
  | "invalid-nutri-score"
  | "invalid-photo"
  | "invalid-reference"
  | "invalid-role"
  | "invalid-portion"
  | "conversion-required"
  | "invalid-amount"
  | "out-of-range";

/** Longest description accepted; it is for the AI and for the athlete, not a place for a recipe. */
export const MAX_DESCRIPTION = 500;

const BARCODE = /^(\d{8}|\d{12}|\d{13}|\d{14})$/;
/** No food holds more than ~900 kcal per 100 g (pure fat is about 884): above it a value was mistyped. */
const MAX_KCAL_PER_100 = 900;

function sizeOk(size: Quantity | null | undefined, basis: "g" | "ml"): boolean {
  if (size === null || size === undefined) return true;
  const mass = size.unit === "g" || size.unit === "kg";
  const volume = size.unit === "ml" || size.unit === "l";
  return size.amount > 0 && (basis === "g" ? mass : volume);
}

export function createFood(input: FoodInput): Result<Food, FoodError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name === "" || name.length > 120) return err("invalid-name");
  if (input.basis !== "g" && input.basis !== "ml") return err("invalid-basis");
  if (!(FOOD_SOURCES as readonly string[]).includes(input.source)) return err("invalid-source");

  const values: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    const v = input.per100[key];
    if (v === undefined || v === null) { values[key] = null; continue; }
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return err("invalid-nutrient");
    values[key] = v;
  }
  if ((values["kcal"] ?? 0) > MAX_KCAL_PER_100) return err("invalid-nutrient");
  const macros = (values["protein"] ?? 0) + (values["carbs"] ?? 0) + (values["fat"] ?? 0);
  // a small tolerance for rounding on labels
  if (macros > 100.5) return err("macros-exceed-100");
  for (const key of ["fibre", "sugars", "saturated", "salt"] as const) {
    if ((values[key] ?? 0) > 100) return err("invalid-nutrient");
  }

  const barcode = input.barcode ?? null;
  if (barcode !== null && !BARCODE.test(barcode)) return err("invalid-barcode");
  if (!sizeOk(input.pieceSize, input.basis) || !sizeOk(input.packSize, input.basis)) return err("invalid-size");

  const descriptionText = input.description === undefined || input.description === null ? "" : input.description;
  if (typeof descriptionText !== "string" || descriptionText.length > MAX_DESCRIPTION) return err("invalid-description");
  const description = descriptionText.trim() === "" ? null : descriptionText.trim();
  const aisle = input.aisle ?? null;
  if (aisle !== null && !(AISLES as readonly string[]).includes(aisle)) return err("invalid-aisle");
  const aisleBy = aisle === null ? null : (input.aisleBy ?? "user");
  if (aisle === null && input.aisleBy !== undefined && input.aisleBy !== null) return err("invalid-aisle");
  if (aisleBy !== null && !(AISLE_SETTERS as readonly string[]).includes(aisleBy)) return err("invalid-aisle");

  const nutriScore = nutriScoreOf(input.nutriScore, input.basis, values as NutrientAmounts);
  if (!nutriScore.ok) return nutriScore;
  const photo = photoOf(input.photo);
  if (!photo.ok) return photo;
  const reference = referenceOf(input.reference);
  if (!reference.ok) return reference;
  if (input.source === "reference" && reference.value === null) return err("invalid-reference");
  const role = input.role ?? null;
  if (role !== null && !(FOOD_ROLES as readonly string[]).includes(role)) return err("invalid-role");
  const portion = portionOf(input.portion, input.basis, input.pieceSize ?? null, input.packSize ?? null);
  if (!portion.ok) return portion;

  return ok(Object.freeze({
    id: input.id,
    name,
    brand: input.brand === undefined || input.brand === null || input.brand.trim() === "" ? null : input.brand.trim(),
    basis: input.basis,
    per100: Object.freeze(values) as NutrientAmounts,
    barcode,
    source: input.source,
    confirmed: input.confirmed ?? (input.source !== "ai-estimate"),
    pieceSize: input.pieceSize ?? null,
    packSize: input.packSize ?? null,
    description,
    aisle,
    aisleBy,
    nutriScore: nutriScore.value,
    photo: photo.value,
    reference: reference.value,
    role,
    portion: portion.value,
  }) as Food);
}

/** Biggest portion bound accepted: 5 kg (or 5 l) of one food, or 100 pieces or packs, is a typo, not a portion. */
const MAX_PORTION_BASIS = 5000;
const MAX_PORTION_COUNT = 100;

function portionOf(input: FoodPortion | null | undefined, basis: "g" | "ml", pieceSize: Quantity | null, packSize: Quantity | null): Result<FoodPortion | null, FoodError> {
  if (input === undefined || input === null) return ok(null);
  if (!isObject(input) || !isObject(input.min) || !isObject(input.max)) return err("invalid-portion");
  const { min, max } = input;
  if (min.unit !== max.unit) return err("invalid-portion");
  const unit = min.unit;
  if (unit !== basis && unit !== "piece" && unit !== "pack") return err("invalid-portion");
  if ((unit === "piece" && pieceSize === null) || (unit === "pack" && packSize === null)) return err("invalid-portion");
  const top = unit === basis ? MAX_PORTION_BASIS : MAX_PORTION_COUNT;
  const fine = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0 && x <= top;
  if (!fine(min.amount) || !fine(max.amount) || min.amount > max.amount) return err("invalid-portion");
  const low = createQuantity(min.amount, unit);
  const high = createQuantity(max.amount, unit);
  if (!low.ok || !high.ok) return err("invalid-portion");
  return ok(Object.freeze({ min: low.value, max: high.value }));
}

const isObject = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The fingerprint as stored: every nutrient key present, each a finite non-negative number or null. */
function fingerprintOf(raw: unknown): NutriScoreBasis | null {
  if (!isObject(raw) || (raw["basis"] !== "g" && raw["basis"] !== "ml") || !isObject(raw["per100"])) return null;
  const amounts: Record<string, number | null> = {};
  for (const key of NUTRIENT_KEYS) {
    const v = raw["per100"][key];
    if (v === undefined || v === null) { amounts[key] = null; continue; }
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
    amounts[key] = v;
  }
  return Object.freeze({ basis: raw["basis"], per100: Object.freeze(amounts) as NutrientAmounts });
}

function nutriScoreOf(input: NutriScoreInput | null | undefined, basis: "g" | "ml", per100: NutrientAmounts): Result<NutriScore | null, FoodError> {
  if (input === undefined || input === null) return ok(null);
  if (!isObject(input)) return err("invalid-nutri-score");
  if (!(NUTRI_SCORE_GRADES as readonly string[]).includes(input.grade)) return err("invalid-nutri-score");
  if (!(NUTRI_SCORE_SOURCES as readonly string[]).includes(input.source)) return err("invalid-nutri-score");
  let readFrom: NutriScoreBasis | null;
  if (input.readFrom === undefined || input.readFrom === null) {
    // A letter read from Open Food Facts always says which values it was read with; one typed now refers to today's.
    if (input.source === "open-food-facts") return err("invalid-nutri-score");
    readFrom = Object.freeze({ basis, per100 });
  } else {
    readFrom = fingerprintOf(input.readFrom);
    if (readFrom === null) return err("invalid-nutri-score");
  }
  return ok(Object.freeze({ grade: input.grade, source: input.source, readFrom }));
}

function photoOf(input: FoodPhotoInput | null | undefined): Result<FoodPhoto | null, FoodError> {
  if (input === undefined || input === null) return ok(null);
  if (!isObject(input)) return err("invalid-photo");
  if (input.source === "open-food-facts") {
    if (!isOffImageUrl(input.url)) return err("invalid-photo");
    const large = input.largeUrl ?? null;
    if (large !== null && !isOffImageUrl(large)) return err("invalid-photo");
    return ok(Object.freeze({ source: "open-food-facts" as const, url: input.url, largeUrl: large, attribution: OFF_PHOTO_ATTRIBUTION }));
  }
  if (input.source === "own") {
    if (!isPhotoPath(input.path)) return err("invalid-photo");
    if (!Number.isInteger(input.bytes) || input.bytes < 1 || input.bytes > MAX_PHOTO_BYTES) return err("invalid-photo");
    if (!Number.isSafeInteger(input.updatedAt) || input.updatedAt < 0) return err("invalid-photo");
    return ok(Object.freeze({ source: "own" as const, path: input.path, bytes: input.bytes, updatedAt: input.updatedAt }));
  }
  return err("invalid-photo");
}

/**
 * True when the food has a Nutri-Score letter and its nutrients (or its basis) are no longer the ones the letter was
 * read with: the letter is kept, but it describes a product that has been edited since. The screen says so; nothing is
 * recomputed and nothing is dropped silently. A food without a letter is never stale.
 */
export function nutriScoreIsStale(food: Pick<Food, "basis" | "per100" | "nutriScore">): boolean {
  const score = food.nutriScore;
  if (score === null) return false;
  if (score.readFrom.basis !== food.basis) return true;
  return NUTRIENT_KEYS.some((key) => score.readFrom.per100[key] !== food.per100[key]);
}

const BASIS_UNITS: Readonly<Record<"g" | "ml", Unit>> = { g: "g", ml: "ml" };

/** The declared conversion of a food between pieces/packs and its basis unit, if it has one for `unit`. */
export function conversionFor(food: Food, unit: Unit): Conversion | undefined {
  const size = unit === "piece" ? food.pieceSize : unit === "pack" ? food.packSize : null;
  if (size === null) return undefined;
  const from = { amount: 1, unit } as Quantity;
  const made = createConversion(from, size);
  return made.ok ? made.value : undefined;
}

/** How many grams (or millilitres) a quantity of this food is. Pieces and packs need the food's declared size. */
export function amountInBasis(food: Food, quantity: Quantity): Result<number, FoodError> {
  const basis = BASIS_UNITS[food.basis];
  const direct = convertQuantity(quantity, basis);
  if (direct.ok) return ok(direct.value.amount);
  if (direct.error !== "conversion-required") return err("invalid-amount");
  const conversion = conversionFor(food, quantity.unit);
  if (conversion === undefined) return err("conversion-required");
  const converted = convertQuantity(quantity, basis, conversion);
  return converted.ok ? ok(converted.value.amount) : err(converted.error === "conversion-required" ? "conversion-required" : "out-of-range");
}

/** Nutrients in a quantity of the food. Unknown stays unknown. */
export function nutrientsOf(food: Food, quantity: Quantity): Result<NutrientAmounts, FoodError> {
  const amount = amountInBasis(food, quantity);
  if (!amount.ok) return amount;
  return ok(scaleNutrients(food.per100, amount.value / 100));
}
