import {
  AISLES,
  AISLE_SETTERS,
  FOOD_ROLES,
  FOOD_SOURCES,
  REFERENCE_DATA_TYPES,
  REFERENCE_PROVIDERS,
  NUTRIENT_KEYS,
  NUTRI_SCORE_GRADES,
  OFF_DERIVED,
  createFood,
  createMoney,
  createPrice,
  createQuantity,
  err,
  isIsoDate,
  normalizeBarcode,
  ok,
  type Food,
  type FoodInput,
  type FoodPhotoInput,
  type FoodPortion,
  type NutrientKey,
  type NutriScoreInput,
  type Price,
  type Quantity,
  type Result,
  type Unit,
} from "@sinew/domain";
import type { FoodPrice } from "@sinew/data";
import { z } from "zod";
import { minorToText, parseDecimal, parseMinorUnits } from "./numbers";

/*
  The editing state of a food is made of TEXT (what the person typed), not of numbers: an empty field is "unknown"
  (null), never 0, and half-typed input must survive. The domain factories decide what is valid; this file only turns
  text into their input and their refusals into a short list of problems, each tied to a field.
*/

const UNITS = ["g", "kg", "ml", "l", "piece", "pack"] as const satisfies readonly Unit[];
/** What the person typed: zero is a legal thing to type on the way to 0,5, and is refused when the food is built. */
export const SizeSchema = z.object({ amount: z.number().nonnegative(), unit: z.enum(UNITS) });
export type SizeValue = z.infer<typeof SizeSchema>;

const NutrientTextSchema = z.object({
  kcal: z.string(),
  protein: z.string(),
  carbs: z.string(),
  fat: z.string(),
  fibre: z.string(),
  sugars: z.string(),
  saturated: z.string(),
  salt: z.string(),
});

/** The record of a reference database the values were taken from (the form keeps the day as text; the domain checks it when the food is built). */
export const FormReferenceSchema = z.object({ provider: z.enum(REFERENCE_PROVIDERS), id: z.string(), name: z.string(), dataType: z.enum(REFERENCE_DATA_TYPES), accessedAt: z.string() });
export type FormReference = z.infer<typeof FormReferenceSchema>;

export const FoodFormSchema = z.object({
  name: z.string(),
  brand: z.string(),
  barcode: z.string(),
  basis: z.enum(["g", "ml"]),
  source: z.enum(FOOD_SOURCES),
  confirmed: z.boolean(),
  per100: NutrientTextSchema,
  piece: SizeSchema.nullable(),
  pack: SizeSchema.nullable(),
  description: z.string(),
  aisle: z.enum([...AISLES, ""]),
  aisleBy: z.enum(AISLE_SETTERS).nullable(),
  priceAmount: z.string(),
  pricePer: SizeSchema,
  /** The day an AI estimated the price shown, or `null` when it is stored or typed: the price then keeps its «estimated» origin until the person types another. */
  priceAiAt: z.string().nullable().default(null),
  /** The reference record the values came from, or `null`. A draft saved before this existed has none. */
  reference: FormReferenceSchema.nullable().default(null),
  /** The role in a meal for the filling towards the limits; empty: none. A draft saved before this existed has none. */
  role: z.enum([...FOOD_ROLES, ""]).default(""),
  /** The range of one portion, as typed; both empty: not stated. */
  portionMin: z.string().default(""),
  portionMax: z.string().default(""),
  /** The unit of the range: `null` is the food's basis (g or ml), the only one the form offers; a piece or pack range kept from elsewhere stays in its unit. */
  portionUnit: z.enum(["piece", "pack"]).nullable().default(null),
});
export type FoodForm = z.infer<typeof FoodFormSchema>;

/** Where a draft came from when it did not start empty: the barcode of the Open Food Facts product and what was worked out or dropped on import. */
export const OffOriginSchema = z.object({
  code: z.string(),
  derived: z.array(z.enum(OFF_DERIVED)),
  discarded: z.array(z.enum(NUTRIENT_KEYS)),
  /** The Nutri-Score letter Open Food Facts gave, with the values it was read against (the form cannot edit it, so it travels here until the food is saved). */
  nutriScore: z.object({ grade: z.enum(NUTRI_SCORE_GRADES), basis: z.enum(["g", "ml"]), per100: z.record(z.enum(NUTRIENT_KEYS), z.number().nullable()) }).nullish(),
  /** The picture Open Food Facts gave. */
  photo: z.object({ url: z.string(), largeUrl: z.string().nullable() }).nullish(),
});
export type OffOrigin = z.infer<typeof OffOriginSchema>;

export const FoodDraftSchema = z.object({ form: FoodFormSchema, origin: OffOriginSchema.nullable() });
export type FoodDraft = z.infer<typeof FoodDraftSchema>;

export const CURRENCY = "EUR" as const;

export function defaultPricePer(basis: "g" | "ml"): SizeValue {
  return { amount: 1, unit: basis === "g" ? "kg" : "l" };
}

export function emptyForm(basis: "g" | "ml" = "g"): FoodForm {
  return {
    name: "",
    brand: "",
    barcode: "",
    basis,
    source: "user",
    confirmed: true,
    per100: { kcal: "", protein: "", carbs: "", fat: "", fibre: "", sugars: "", saturated: "", salt: "" },
    piece: null,
    pack: null,
    description: "",
    aisle: "",
    aisleBy: null,
    priceAmount: "",
    pricePer: defaultPricePer(basis),
    priceAiAt: null,
    reference: null,
    role: "",
    portionMin: "",
    portionMax: "",
    portionUnit: null,
  };
}

const numberText = (value: number | null | undefined): string => (value === null || value === undefined ? "" : String(value));
const sizeOf = (quantity: Quantity | null | undefined): SizeValue | null => (quantity === null || quantity === undefined ? null : { amount: quantity.amount, unit: quantity.unit });

export function formFromFood(food: Food, price: FoodPrice | undefined): FoodForm {
  const per100 = emptyForm().per100;
  for (const key of NUTRIENT_KEYS) per100[key] = numberText(food.per100[key]);
  return {
    name: food.name,
    brand: food.brand ?? "",
    barcode: food.barcode ?? "",
    basis: food.basis,
    source: food.source,
    confirmed: food.confirmed,
    per100,
    piece: sizeOf(food.pieceSize),
    pack: sizeOf(food.packSize),
    description: food.description ?? "",
    aisle: food.aisle ?? "",
    aisleBy: food.aisleBy,
    priceAmount: price === undefined ? "" : minorToText(price.price.money.minor),
    pricePer: price === undefined ? defaultPricePer(food.basis) : { amount: price.price.per.amount, unit: price.price.per.unit },
    priceAiAt: price !== undefined && price.price.source === "ai-estimate" ? price.price.asOf : null,
    reference: food.reference === null ? null : { provider: food.reference.provider, id: food.reference.id, name: food.reference.name, dataType: food.reference.dataType, accessedAt: food.reference.accessedAt },
    role: food.role ?? "",
    portionMin: numberText(food.portion?.min.amount),
    portionMax: numberText(food.portion?.max.amount),
    portionUnit: food.portion === null || food.portion.min.unit === food.basis ? null : food.portion.min.unit === "pack" ? "pack" : "piece",
  };
}

/** A draft from the input the Open Food Facts mapping gives: unknown values stay empty, nothing is invented. */
export function formFromFoodInput(input: FoodInput): FoodForm {
  const form = emptyForm(input.basis);
  for (const key of NUTRIENT_KEYS) form.per100[key] = numberText(input.per100[key]);
  return {
    ...form,
    name: input.name,
    brand: input.brand ?? "",
    barcode: input.barcode ?? "",
    source: input.source,
    confirmed: input.confirmed ?? false,
    pack: sizeOf(input.packSize),
  };
}

export function missingNutrients(form: FoodForm): readonly NutrientKey[] {
  return NUTRIENT_KEYS.filter((key) => form.per100[key].trim() === "");
}

/** Two forms are the same when their canonical text is: used to tell a draft from the saved food. */
export function sameForm(a: FoodForm, b: FoodForm): boolean {
  const canon = (f: FoodForm): string => JSON.stringify([f.name, f.brand, f.barcode, f.basis, f.source, f.confirmed, NUTRIENT_KEYS.map((k) => f.per100[k]), f.piece, f.pack, f.description, f.aisle, f.aisleBy, f.priceAmount, f.pricePer, f.priceAiAt, f.reference, f.role, f.portionMin, f.portionMax, f.portionUnit]);
  return canon(a) === canon(b);
}

/** The text fields a scan, a photo or the AI filled in: the ones whose text differs between the form before and after (SNW-341). */
export type AppliedField = "name" | "brand" | "barcode" | `per100.${NutrientKey}`;
export function changedFields(before: FoodForm, after: FoodForm): readonly AppliedField[] {
  const out: AppliedField[] = [];
  for (const key of ["name", "brand", "barcode"] as const) if (before[key] !== after[key]) out.push(key);
  for (const key of NUTRIENT_KEYS) if (before.per100[key] !== after.per100[key]) out.push(`per100.${key}`);
  return out;
}

// ---------------------------------------------------------------- turning the text into a food

export type FieldKey = "form" | "name" | "barcode" | "description" | "piece" | "pack" | "price" | "portion" | NutrientKey;
export type ProblemCode =
  | "required"
  | "too-long"
  | "negative"
  | "not-a-number"
  | "barcode-digits"
  | "barcode-length"
  | "barcode-check"
  | "size"
  | "price"
  | "portion"
  | "quantity"
  | "description-long"
  | "macros-exceed"
  | "nutrient-range"
  | "nutri-score"
  | "photo"
  | "unknown";
export type FormProblem = Readonly<{ field: FieldKey; code: ProblemCode }>;

const sizeFits = (size: SizeValue | null, basis: "g" | "ml"): boolean => size === null || (size.amount > 0 && (basis === "g" ? size.unit === "g" || size.unit === "kg" : size.unit === "ml" || size.unit === "l"));

function quantityOf(size: SizeValue | null): Quantity | null {
  if (size === null) return null;
  const made = createQuantity(size.amount, size.unit);
  return made.ok ? made.value : null;
}

/** What the form does not edit but a stored food has: the Nutri-Score letter (with the values it was read from) and the photo. An edit must hand them back, or saving would erase them. */
export type KeptFields = Readonly<{ nutriScore: NutriScoreInput | null; photo: FoodPhotoInput | null }>;
export const NOTHING_KEPT: KeptFields = { nutriScore: null, photo: null };

/** What an import from Open Food Facts keeps for the food it is about to become: its letter (with the values it was read against) and its picture. */
export function keptFromOrigin(origin: OffOrigin | null): KeptFields {
  if (origin === null) return NOTHING_KEPT;
  const letter = origin.nutriScore;
  return {
    nutriScore: letter === undefined || letter === null ? null : { grade: letter.grade, source: "open-food-facts", readFrom: { basis: letter.basis, per100: letter.per100 } },
    photo: origin.photo === undefined || origin.photo === null ? null : { source: "open-food-facts", url: origin.photo.url, largeUrl: origin.photo.largeUrl },
  };
}

/** The typed range: `null` when both bounds are empty, `invalid` when only one is typed or a bound is not a positive number (the domain checks the rest). */
function portionOf(form: FoodForm): FoodPortion | null | "invalid" {
  const low = parseDecimal(form.portionMin);
  const high = parseDecimal(form.portionMax);
  if (low.kind === "empty" && high.kind === "empty") return null;
  if (low.kind !== "number" || high.kind !== "number") return "invalid";
  const unit = form.portionUnit ?? form.basis;
  const min = createQuantity(low.value, unit);
  const max = createQuantity(high.value, unit);
  if (!min.ok || !max.ok || !(low.value > 0) || low.value > high.value) return "invalid";
  return { min: min.value, max: max.value };
}

/** The food the form describes, or every reason it cannot be saved yet. `kept` carries over what the form has no field for. */
export function buildFood(form: FoodForm, id: string, kept: KeptFields = NOTHING_KEPT): Result<Food, readonly FormProblem[]> {
  const problems: FormProblem[] = [];
  const name = form.name.trim();
  if (name === "") problems.push({ field: "name", code: "required" });
  else if (name.length > 120) problems.push({ field: "name", code: "too-long" });

  const per100: Partial<Record<NutrientKey, number | null>> = {};
  for (const key of NUTRIENT_KEYS) {
    const parsed = parseDecimal(form.per100[key]);
    if (parsed.kind === "invalid") problems.push({ field: key, code: parsed.reason === "negative" ? "negative" : "not-a-number" });
    else per100[key] = parsed.kind === "number" ? parsed.value : null;
  }

  let barcode: string | null = null;
  if (form.barcode.trim() !== "") {
    const normal = normalizeBarcode(form.barcode);
    if (normal.ok) barcode = normal.value;
    else problems.push({ field: "barcode", code: normal.error === "not-digits" ? "barcode-digits" : normal.error === "bad-length" ? "barcode-length" : "barcode-check" });
  }
  if (!sizeFits(form.piece, form.basis)) problems.push({ field: "piece", code: "size" });
  if (!sizeFits(form.pack, form.basis)) problems.push({ field: "pack", code: "size" });
  const portion = portionOf(form);
  if (portion === "invalid") problems.push({ field: "portion", code: "portion" });
  if (problems.length > 0) return err(problems);

  const made = createFood({
    id,
    name,
    brand: form.brand,
    basis: form.basis,
    per100,
    barcode,
    source: form.source,
    confirmed: form.confirmed,
    pieceSize: quantityOf(form.piece),
    packSize: quantityOf(form.pack),
    description: form.description,
    aisle: form.aisle === "" ? null : form.aisle,
    aisleBy: form.aisle === "" ? null : (form.aisleBy ?? "user"),
    nutriScore: kept.nutriScore,
    photo: kept.photo,
    reference: form.reference !== null && isIsoDate(form.reference.accessedAt) ? { ...form.reference, accessedAt: form.reference.accessedAt } : null,
    role: form.role === "" ? null : form.role,
    portion: portion === "invalid" ? null : portion,
  });
  if (made.ok) return made;
  const byError: Partial<Record<typeof made.error, FormProblem>> = {
    "invalid-name": { field: "name", code: "required" },
    "invalid-description": { field: "description", code: "description-long" },
    "invalid-barcode": { field: "barcode", code: "barcode-check" },
    "macros-exceed-100": { field: "form", code: "macros-exceed" },
    "invalid-nutrient": { field: "form", code: "nutrient-range" },
    "invalid-size": { field: "form", code: "size" },
    "invalid-nutri-score": { field: "form", code: "nutri-score" },
    "invalid-photo": { field: "form", code: "photo" },
    "invalid-reference": { field: "form", code: "unknown" },
    "invalid-role": { field: "form", code: "unknown" },
    "invalid-portion": { field: "portion", code: "portion" },
  };
  return err([byError[made.error] ?? { field: "form", code: "unknown" }]);
}

/**
 * The price the form describes: `null` when the field is empty, the previous price untouched when nothing about it was
 * changed (its origin and date stay), and a new one otherwise: typed by the person (confirmed, dated today) or estimated by an AI (not confirmed).
 */
export function buildPrice(form: FoodForm, today: string, previous: FoodPrice | undefined): Result<Price | null, readonly FormProblem[]> {
  const typed = parseMinorUnits(form.priceAmount);
  if (typed.kind === "empty") return ok(null);
  if (typed.kind === "invalid" || !isIsoDate(today)) return err([{ field: "price", code: "price" }]);
  const money = createMoney(typed.minor, CURRENCY);
  const per = createQuantity(form.pricePer.amount, form.pricePer.unit);
  if (!money.ok || !per.ok) return err([{ field: "price", code: "price" }]);
  if (previous !== undefined && previous.price.money.minor === typed.minor && previous.price.per.amount === per.value.amount && previous.price.per.unit === per.value.unit) return ok(previous.price);
  // A price an AI estimated stays an unconfirmed estimate, dated on the day of the answer, until the person types another.
  const estimatedOn = form.priceAiAt !== null && isIsoDate(form.priceAiAt) ? form.priceAiAt : null;
  const made = estimatedOn === null ? createPrice(money.value, per.value, "user", today, true) : createPrice(money.value, per.value, "ai-estimate", estimatedOn, false);
  return made.ok ? ok(made.value) : err([{ field: "price", code: "price" }]);
}
