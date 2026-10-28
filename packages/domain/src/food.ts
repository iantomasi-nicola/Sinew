import { convertQuantity, createConversion, type Conversion, type Quantity, type Unit } from "./quantity";
import { NUTRIENT_KEYS, scaleNutrients, type NutrientAmounts, type NutrientKey } from "./nutrition";
import { err, ok, type Result } from "./result";

/** Where the nutrition values of a food come from. A generated estimate is never presented as a label value. */
export const FOOD_SOURCES = ["user", "open-food-facts", "label", "ai-estimate"] as const;
export type FoodSource = (typeof FOOD_SOURCES)[number];

/** Supermarket aisles, the same ten as the old Engine; a food belongs to at most one. */
export const AISLES = ["produce", "meat", "fish", "dairy", "bakery", "pantry", "frozen", "snacks", "drinks", "other"] as const;
export type Aisle = (typeof AISLES)[number];
/** Who set the aisle: the athlete (never replaced silently) or a suggestion accepted from the AI. */
export const AISLE_SETTERS = ["user", "ai"] as const;
export type AisleSetter = (typeof AISLE_SETTERS)[number];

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
  }) as Food);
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
