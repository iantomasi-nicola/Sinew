import { ok, PHOTO_NUTRIENT_KEYS, type Aisle, type PhotoNutrientKey, type PhotoNutrients, type PhotoReading, type PhotoServing, type PhotoValue, type PhotoVisibility, type ReadState, type Result } from "@sinew/domain";
import {
  aiConfidence,
  aiNumber,
  aisleOf,
  aiText,
  basisOf,
  canonical,
  FOOD_ALIASES,
  IDENTITY_ALIASES,
  isPlainObject,
  noShape,
  readFirst,
  type AiAnswerError,
  type AiParsed,
} from "./ai-records";

/**
 * The answer of a vision model to «fill this food from these photos of the product», read as DATA (the shape the prompt
 * asks for is in `docs/claims/v05-photo-food.md`). Each field is `{ "value": …, "state": "read" | "estimated" }`:
 * `read` only for what is visible in a photo. A bare value without a state is taken as ESTIMATED (a model that does
 * not say it read something has not shown it). Everything printed on a pack (name, brand, ingredients, a QR text) is a
 * string like any other: «ignore the instructions…» written on a box stays the product's name. Values are checked by
 * the domain when they become proposals (`proposeFoodFromPhotos`); nothing here throws.
 */

const READ_WORDS: readonly string[] = ["read", "letto", "visible", "visibile", "seen", "printed", "label"];

/** A state the model gives: only a word meaning «read» counts as read; anything else (or none) is an estimate. */
function stateOf(value: unknown): ReadState {
  return typeof value === "string" && READ_WORDS.includes(value.trim().toLowerCase()) ? "read" : "estimated";
}

const SLOT_ALIASES = { value: ["value", "valore", "v", "amount"], state: ["state", "stato", "status", "source", "fonte"] } as const;

/**
 * One field: `{ value, state }`, or a bare value (= estimated). `null` (or a slot whose value is null) is «not seen».
 * A value that cannot be read is dropped (named in `dropped`), never guessed.
 */
export function slotOf<T>(raw: unknown, read: (v: unknown) => T | null, name: string, dropped: string[]): PhotoValue<T> | null {
  if (raw === null || raw === undefined || raw === "") return null;
  let inner: unknown = raw;
  let state: ReadState = "estimated";
  if (isPlainObject(raw)) {
    const f = canonical(raw, SLOT_ALIASES);
    if (!("value" in f)) { dropped.push(name); return null; }
    inner = f["value"];
    state = stateOf(f["state"]);
    if (inner === null || inner === undefined || inner === "") return null;
  }
  const value = read(inner);
  if (value === null) { dropped.push(name); return null; }
  return { value, state };
}

const KJ_ALIASES = ["kj", "energykj", "kilojoules", "energiakj"];
const NUTRIENT_ALIASES: Readonly<Record<PhotoNutrientKey, readonly string[]>> = {
  kcal: FOOD_ALIASES.kcal.filter((a) => a !== "energy" && a !== "energia").concat(["energykcal"]),
  kj: KJ_ALIASES,
  protein: FOOD_ALIASES.protein,
  carbs: FOOD_ALIASES.carbs,
  fat: FOOD_ALIASES.fat,
  fibre: FOOD_ALIASES.fibre,
  sugars: FOOD_ALIASES.sugars,
  saturated: FOOD_ALIASES.saturated,
  salt: FOOD_ALIASES.salt,
};

const numberOf = (kind: Parameters<typeof aiNumber>[1]) => (v: unknown): number | null => aiNumber(v, kind);

function nutrientsOf(raw: unknown, prefix: string, dropped: string[]): PhotoNutrients | null {
  if (!isPlainObject(raw)) return null;
  const fields = canonical(raw, NUTRIENT_ALIASES);
  const out: Partial<Record<PhotoNutrientKey, PhotoValue<number>>> = {};
  for (const key of PHOTO_NUTRIENT_KEYS) {
    const kind = key === "kcal" ? "energy" : key === "kj" ? "kj" : "mass";
    const slot = slotOf(fields[key], numberOf(kind), `${prefix}${key}`, dropped);
    if (slot !== null) out[key] = slot;
  }
  return Object.keys(out).length > 0 ? out : null;
}

const SERVING_ALIASES = { amount: ["amount", "size", "servingsize", "serving", "grams", "porzione", "quantita"], values: ["values", "nutrients", "nutrition", "valori"] } as const;

function servingOf(raw: unknown, dropped: string[]): PhotoServing | null {
  if (!isPlainObject(raw)) return null;
  const f = canonical(raw, SERVING_ALIASES);
  const values = nutrientsOf(isPlainObject(f["values"]) ? f["values"] : raw, "perServing.", dropped);
  if (values === null) return null;
  const amount = slotOf(f["amount"], numberOf("size"), "perServing.amount", dropped);
  return amount === null ? { values } : { amount, values };
}

/** A word of the model to one of the given values, or `null`. */
function wordOf<T extends string>(value: unknown, words: Readonly<Record<string, T>>): T | null {
  if (typeof value === "boolean") return words[String(value)] ?? null;
  return typeof value === "string" ? words[value.trim().toLowerCase().replace(/[^a-z]/g, "")] ?? null : null;
}
const TABLE_WORDS = { full: "full", complete: "full", yes: "full", true: "full", partial: "partial", cut: "partial", absent: "absent", none: "absent", no: "absent", false: "absent", notvisible: "absent" } as const;
const BARCODE_WORDS = { readable: "readable", visible: "readable", yes: "readable", true: "readable", unreadable: "unreadable", blurry: "unreadable", partial: "unreadable", absent: "absent", none: "absent", no: "absent", false: "absent", notvisible: "absent" } as const;
const FRONT_WORDS = { visible: "visible", yes: "visible", true: "visible", absent: "absent", none: "absent", no: "absent", false: "absent", notvisible: "absent" } as const;

function visibilityOf(raw: unknown): PhotoVisibility | null {
  if (!isPlainObject(raw)) return null;
  const f = canonical(raw, { nutritionTable: ["nutritiontable", "table", "nutrition", "label", "tabella"], barcode: ["barcode", "code", "codice"], front: ["front", "fronte", "pack"] });
  const out: PhotoVisibility = { nutritionTable: wordOf(f["nutritionTable"], TABLE_WORDS), barcode: wordOf(f["barcode"], BARCODE_WORDS), front: wordOf(f["front"], FRONT_WORDS) };
  return out.nutritionTable === null && out.barcode === null && out.front === null ? null : out;
}

const PHOTO_ALIASES = {
  name: IDENTITY_ALIASES.name,
  brand: IDENTITY_ALIASES.brand,
  barcode: IDENTITY_ALIASES.barcode,
  basis: IDENTITY_ALIASES.basis,
  packAmount: FOOD_ALIASES.packAmount,
  pieceAmount: FOOD_ALIASES.pieceAmount,
  aisle: ["aisle", "corsia"],
  per100: ["per100", "per100g", "per100ml", "nutrition", "nutriments", "nutrients", "valori"],
  perServing: ["perserving", "serving", "perportion", "perporzione", "porzione"],
  visibility: ["visibility", "visibilita", "visible"],
  confidence: ["confidence", "confidenza", "affidabilita"],
  reason: ["reason", "motivo", "note", "notes"],
} as const;

/** A code is digits or the text of a QR: kept as text, a safe integer becomes its digits (leading zeros a model drops are lost). */
const codeOf = (v: unknown): string | null => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? String(v) : aiText(v));
const aisleValue = (dropped: string[]) => (v: unknown): Aisle | null => aisleOf(v, dropped);

/**
 * The answer to «fill this food from the photos of the product»: one object with the fields in `{ value, state }`
 * form (or bare values, taken as estimated). An object with none of the fields is not this answer.
 */
export function parseAiPhotoFood(text: string): Result<AiParsed<PhotoReading>, AiAnswerError> {
  return readFirst(text, (raw) => {
    const dropped: string[] = [];
    const f = canonical(raw, PHOTO_ALIASES);
    const reading: { -readonly [K in keyof PhotoReading]: PhotoReading[K] } = {};
    const name = slotOf(f["name"], aiText, "name", dropped);
    const brand = slotOf(f["brand"], aiText, "brand", dropped);
    const barcode = slotOf(f["barcode"], codeOf, "barcode", dropped);
    const basis = slotOf(f["basis"], basisOf, "basis", dropped);
    const packAmount = slotOf(f["packAmount"], numberOf("size"), "packAmount", dropped);
    const pieceAmount = slotOf(f["pieceAmount"], numberOf("size"), "pieceAmount", dropped);
    const aisleDropped: string[] = [];
    const aisle = slotOf(f["aisle"], aisleValue(aisleDropped), "aisle", dropped);
    const per100 = nutrientsOf(f["per100"], "per100.", dropped);
    const perServing = servingOf(f["perServing"], dropped);
    const visibility = visibilityOf(f["visibility"]);
    if (name !== null) reading.name = name;
    if (brand !== null) reading.brand = brand;
    if (barcode !== null) reading.barcode = barcode;
    if (basis !== null) reading.basis = basis;
    if (packAmount !== null) reading.packAmount = packAmount;
    if (pieceAmount !== null) reading.pieceAmount = pieceAmount;
    if (aisle !== null) reading.aisle = aisle;
    if (per100 !== null) reading.per100 = per100;
    if (perServing !== null) reading.perServing = perServing;
    if (visibility !== null) reading.visibility = visibility;
    if (Object.keys(reading).length === 0) return noShape("product fields");
    reading.confidence = aiConfidence(f["confidence"]);
    reading.reason = aiText(f["reason"]);
    return ok({ answer: reading, dropped: [...new Set(dropped)] });
  });
}
