import { z } from "zod";
import {
  AISLES,
  err,
  isCurrency,
  minorUnitsPerMajor,
  ok,
  validateCheatMeal,
  validateFoodEstimate,
  validateFoodFillAnswer,
  validatePriceEstimate,
  type AiCheatMeal,
  type AiConfidence,
  type AiFoodEstimate,
  type AiFoodFillAnswer,
  type AiPriceEstimate,
  type Aisle,
  type CheatMealKey,
  type Currency,
  type FoodCorrections,
  type FoodFill,
  type FoodFillKey,
  type ProposalError,
  type ProposalErrorCode,
  type Result,
  type ValueRange,
} from "@sinew/domain";
import { oneLine } from "./off-records";

/**
 * What a language model answers is untrusted text. It is read here as DATA: the first JSON object in it that has the
 * expected shape, whatever surrounds it (prose, a markdown code fence, a second object). Numbers may come as strings,
 * with a decimal comma, a unit or a "~"; unknown fields are ignored; texts stay texts (a field that says «ignore the
 * instructions» is a string like any other). Values then go through the same checks as the domain proposals.
 * Nothing here throws, and nothing here touches the network: the caller sends the request and hands over the text.
 */

// ---------------------------------------------------------------- errors

export type AiAnswerError =
  | Readonly<{ kind: "empty"; message: string }>
  | Readonly<{ kind: "too-long"; message: string }>
  | Readonly<{ kind: "invalid-json"; message: string }>
  | Readonly<{ kind: "invalid-shape"; message: string }>
  | Readonly<{ kind: "missing-value"; field: string; message: string }>
  | Readonly<{ kind: "out-of-range"; field: string | null; code: ProposalErrorCode; message: string }>;

/** A failure before any answer: no service set up, the key refused, quota, server, network, time out, stopped by the user. */
export type AiProviderError =
  | Readonly<{ kind: "no-service"; message: string }>
  | Readonly<{ kind: "auth"; status: number; message: string }>
  | Readonly<{ kind: "rate-limited"; message: string }>
  | Readonly<{ kind: "server"; status: number; message: string }>
  | Readonly<{ kind: "http"; status: number; message: string }>
  | Readonly<{ kind: "network"; message: string }>
  | Readonly<{ kind: "timeout"; message: string }>
  | Readonly<{ kind: "aborted"; message: string }>;

export type AiError = AiAnswerError | AiProviderError;

function fromProposalError(e: ProposalError): AiAnswerError {
  if (e.code === "missing-energy" || e.code === "missing-reason") return { kind: "missing-value", field: e.field ?? "kcal", message: oneLine(`The AI answer lacks something: ${e.message}`) };
  return { kind: "out-of-range", field: e.field, code: e.code, message: oneLine(`The AI gave an impossible value: ${e.message}`) };
}

/** Text of a provider's error (key refused, quota) only as a hint for the status: it is never shown or logged, it may echo request data. */
const KEY_REFUSED = /api[_ ]?key[_ ]?invalid|api key not valid|invalid x-api-key|incorrect api key|invalid api key/i;
const KEY_UNUSABLE = /credit|billing|permission|quota exceeded for this key/i;

/** The error for an HTTP status that is not a success. `hint` is the provider's error text, read only to tell a refused key. */
export function aiHttpError(status: number, hint?: string | null): AiProviderError {
  const text = typeof hint === "string" ? hint.slice(0, 500) : "";
  if (status === 401 || (status === 400 && KEY_REFUSED.test(text)) || (status === 403 && KEY_UNUSABLE.test(text))) {
    return { kind: "auth", status, message: `The AI service refused the key (HTTP ${status}): check it in Settings` };
  }
  if (status === 429) return { kind: "rate-limited", message: "The AI service is out of quota right now (HTTP 429)" };
  if (status >= 500) return { kind: "server", status, message: `The AI service is not working right now (HTTP ${status})` };
  return { kind: "http", status, message: `The AI service refused the request (HTTP ${status})` };
}

// ---------------------------------------------------------------- finding the JSON in the text

/** Longer answers are not read at all (a model that loops); far above any answer asked for here. */
export const MAX_ANSWER_CHARS = 100_000;
const MAX_CANDIDATES = 20;

/** The end index (exclusive) of the balanced `{…}` starting at `start`, aware of JSON strings; -1 if it never closes. */
function balancedEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

export const isPlainObject = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Every top-level JSON object in the text, in order (at most 20). Prose, code fences and broken fragments around them
 * are skipped. A JSON string that contains braces is part of its object, never a second one.
 */
export function findJsonObjects(text: string): Result<readonly Readonly<Record<string, unknown>>[], AiAnswerError> {
  if (typeof text !== "string" || text.trim() === "") return err({ kind: "empty", message: "The AI gave an empty answer" });
  if (text.length > MAX_ANSWER_CHARS) return err({ kind: "too-long", message: "The AI answer is too long to be read" });
  const found: Readonly<Record<string, unknown>>[] = [];
  let from = 0;
  let tries = 0;
  while (found.length < MAX_CANDIDATES && tries < MAX_CANDIDATES * 5) {
    const start = text.indexOf("{", from);
    if (start < 0) break;
    tries++;
    const end = balancedEnd(text, start);
    if (end < 0) { from = start + 1; continue; }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.slice(start, end)) as unknown;
    } catch {
      from = start + 1;
      continue;
    }
    if (isPlainObject(parsed)) found.push(parsed);
    from = end;
  }
  return found.length > 0 ? ok(found) : err({ kind: "invalid-json", message: "The AI answer contains no JSON object" });
}

// ---------------------------------------------------------------- loose values

const APPROX = /^(?:~|≈|±|ca\.?|circa|about|approx\.?|approximately|around)\s*/i;
/**
 * "1.234,5", "1,234.5", "12,5", "12.5", "1 234": with both marks the later one is the decimal mark; a single comma or
 * dot is decimal ("12,5"), repeated ones are thousands ("1.234.567"). "1,234" is therefore 1.234: models asked for JSON
 * write plain numbers, and in Italian a comma is decimal.
 */
function decimal(text: string): number | null {
  const t = text.trim();
  const m = /^([+-]?)(\d{1,3}(?: \d{3})+|[\d.,]*\d)$/.exec(t);
  if (m === null) return null;
  const body = (m[2] ?? "").replace(/ /g, "");
  const dots = body.split(".").length - 1;
  const commas = body.split(",").length - 1;
  let normal = body;
  if (dots > 0 && commas > 0) {
    const mark = body.lastIndexOf(".") > body.lastIndexOf(",") ? "." : ",";
    normal = body.split(mark === "." ? "," : ".").join("").replace(mark, ".");
  } else if (commas > 0) normal = commas > 1 ? body.split(",").join("") : body.replace(",", ".");
  else if (dots > 1) normal = body.split(".").join("");
  if (!/^\d*\.?\d+$/.test(normal)) return null;
  const n = Number(normal);
  return Number.isFinite(n) ? (m[1] === "-" ? -n : n) : null;
}

type UnitKind = "energy" | "kj" | "mass" | "size" | "money" | "plain";
const UNITS: Readonly<Record<UnitKind, readonly string[]>> = {
  energy: ["", "kcal", "kcals", "calories", "calorie", "kilocalories"],
  kj: ["", "kj", "kilojoules", "kilojoule"],
  mass: ["", "g", "gr", "grams", "gram", "grammi", "grammo"],
  /** A pack or piece size in the food's basis unit (g or ml). */
  size: ["", "g", "gr", "grams", "gram", "grammi", "grammo", "ml", "millilitres", "milliliters", "millilitri"],
  money: ["", "€", "eur", "euro", "euros", "$", "usd", "£", "gbp", "chf"],
  plain: [""],
};

/**
 * A number as models write it: a number, or a text like "12,5", "~350 kcal", "2,30 €", "€2.30". Anything else, a
 * unit of another kind ("1500 kJ" for kcal) included, is "not stated" (`null`), never zero. Negative numbers pass
 * through: the domain refuses them with a message.
 */
export function aiNumber(value: unknown, kind: UnitKind = "plain"): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.length > 64) return null;
  let t = value.trim().toLowerCase().replace(APPROX, "");
  const lead = /^(€|\$|£)\s*/.exec(t);
  let leadUnit = "";
  if (lead !== null) { leadUnit = lead[1] ?? ""; t = t.slice(lead[0].length); }
  const m = /^([+-]?[\d.,\s]*\d)\s*([^\d\s.,+-].*)?$/.exec(t);
  if (m === null) return null;
  const unit = (m[2] ?? "").replace(/\s*(\/|per)\s*100\s*(g|ml)$/, "").trim() || leadUnit;
  if (!UNITS[kind].includes(unit)) return null;
  return decimal(m[1] ?? "");
}

/** "800-1000", "800–1000 kcal", "800 to 1000", [800, 1000], {low, high} or {min, max}. */
export function aiRange(value: unknown, kind: UnitKind): ValueRange | null {
  let low: number | null = null;
  let high: number | null = null;
  if (Array.isArray(value) && value.length === 2) { low = aiNumber(value[0], kind); high = aiNumber(value[1], kind); }
  else if (isPlainObject(value)) {
    low = aiNumber(value["low"] ?? value["min"], kind);
    high = aiNumber(value["high"] ?? value["max"], kind);
  } else if (typeof value === "string" && value.length <= 64) {
    const m = /^\s*(?:~|≈|ca\.?|circa|about)?\s*(\d[\d.,]*)\s*(?:-|–|—|to|a|fino a)\s*(\d[\d.,]*)\s*(.*)$/i.exec(value);
    if (m !== null && UNITS[kind].includes((m[3] ?? "").trim().toLowerCase())) { low = decimal(m[1] ?? ""); high = decimal(m[2] ?? ""); }
  }
  return low === null || high === null ? null : { low, high };
}

/** Text a model wrote, kept as text (cut at 2 000 characters; the domain cleans it to one line). Non-strings are "not stated". */
const MAX_RAW_TEXT = 2_000;
export function aiText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t === "" ? null : t.slice(0, MAX_RAW_TEXT);
}

const CONFIDENCE_WORDS: Readonly<Record<string, AiConfidence>> = { low: "low", bassa: "low", medium: "medium", media: "medium", moderate: "medium", high: "high", alta: "high" };
export function aiConfidence(value: unknown): AiConfidence | null {
  return typeof value === "string" ? CONFIDENCE_WORDS[value.trim().toLowerCase()] ?? null : null;
}

// ---------------------------------------------------------------- field names

/** Lowercase letters and digits only: "Energy-kcal", "energy_kcal" and "energyKcal" are the same key. */
const keyOf = (k: string): string => k.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The fields of an answer under their canonical names, taken from the first alias present. Only own keys of the
 * object are read, and only the names listed: anything else in the answer (including `__proto__`) is ignored.
 */
export function canonical(raw: Readonly<Record<string, unknown>>, aliases: Readonly<Record<string, readonly string[]>>): Record<string, unknown> {
  const byKey = new Map<string, unknown>();
  for (const key of Object.keys(raw)) {
    const k = keyOf(key);
    if (!byKey.has(k)) byKey.set(k, raw[key]);
  }
  const out: Record<string, unknown> = {};
  for (const [name, names] of Object.entries(aliases)) {
    for (const alias of names) {
      if (byKey.has(alias)) { out[name] = byKey.get(alias); break; }
    }
  }
  return out;
}

export const FOOD_ALIASES: Readonly<Record<FoodFillKey, readonly string[]>> = {
  kcal: ["kcal", "energykcal", "kcalper100g", "kcal100g", "calories", "energy", "energia"],
  protein: ["protein", "proteins", "proteine", "proteina", "proteinsg", "proteing"],
  carbs: ["carbs", "carbohydrates", "carbohydrate", "carboidrati", "carb", "carbsg"],
  fat: ["fat", "fats", "totalfat", "grassi", "lipidi", "fatg"],
  fibre: ["fibre", "fiber", "fibra", "fibre100g", "dietaryfiber"],
  sugars: ["sugars", "sugar", "zuccheri"],
  saturated: ["saturated", "satfat", "saturatedfat", "saturates", "grassisaturi", "saturi"],
  salt: ["salt", "sale"],
  pieceAmount: ["pieceamount", "pieceg", "piecegrams", "pieceweight", "unitweight", "piece"],
  packAmount: ["packamount", "packg", "packsize", "pack", "packageg"],
  aisle: ["aisle", "corsia", "category", "categoria"],
};
const MASS_FIELDS: readonly FoodFillKey[] = ["protein", "carbs", "fat", "fibre", "sugars", "saturated", "salt", "pieceAmount", "packAmount"];
const NOTE_ALIASES = { confidence: ["confidence", "confidenza", "affidabilita"], reason: ["reason", "motivo", "note", "notes", "explanation", "why"] } as const;

/** The plain object of an answer, through Zod: anything that is not a JSON object is refused here. */
const AnswerObjectSchema = z.record(z.string(), z.unknown());

type Dropped = string[];

export function aisleOf(value: unknown, dropped: string[]): Aisle | null {
  if (value === null || value === undefined) return null;
  const t = typeof value === "string" ? value.trim().toLowerCase() : "";
  if ((AISLES as readonly string[]).includes(t)) return t as Aisle;
  dropped.push("aisle");
  return null;
}

function foodValues(fields: Record<string, unknown>, dropped: Dropped): FoodFill {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(FOOD_ALIASES) as FoodFillKey[]) {
    if (!(key in fields)) continue;
    const raw = fields[key];
    if (key === "aisle") { const a = aisleOf(raw, dropped); if (a !== null) out[key] = a; continue; }
    const n = aiNumber(raw, key === "kcal" ? "energy" : MASS_FIELDS.includes(key) ? "mass" : "plain");
    if (n !== null) out[key] = n;
    else if (raw !== null && raw !== undefined && raw !== "") dropped.push(key);
  }
  return out as FoodFill;
}

function noteFields(raw: Readonly<Record<string, unknown>>): { confidence: AiConfidence | null; reason: string | null } {
  const note = canonical(raw, NOTE_ALIASES);
  return { confidence: aiConfidence(note["confidence"]), reason: aiText(note["reason"]) };
}

// ---------------------------------------------------------------- reading answers

/** An answer read as data: what the model gave, and the fields it gave in a form that could not be used (dropped, never guessed). */
export type AiParsed<T> = Readonly<{ answer: T; dropped: readonly string[] }>;

export type Reader<T> = (raw: Readonly<Record<string, unknown>>) => Result<AiParsed<T>, AiAnswerError>;

/** The first object in the text that reads as an answer; if none does, the error of the first one tried. */
export function readFirst<T>(text: string, read: Reader<T>): Result<AiParsed<T>, AiAnswerError> {
  const objects = findJsonObjects(text);
  if (!objects.ok) return objects;
  let first: AiAnswerError | null = null;
  for (const candidate of objects.value) {
    const shaped = AnswerObjectSchema.safeParse(candidate);
    if (!shaped.success) continue;
    const r = read(shaped.data);
    if (r.ok) return r;
    first ??= r.error;
  }
  return err(first ?? { kind: "invalid-shape", message: "The AI answer has no usable object" });
}

export const noShape = (what: string): Result<never, AiAnswerError> => err({ kind: "invalid-shape", message: `The AI answer has none of the ${what} asked for` });

function readCorrections(value: unknown, dropped: Dropped): FoodCorrections {
  if (!isPlainObject(value)) return {};
  const fields = canonical(value, FOOD_ALIASES);
  const out: Record<string, { value: unknown; reason: string }> = {};
  for (const key of Object.keys(fields) as FoodFillKey[]) {
    const c = fields[key];
    if (!isPlainObject(c)) { dropped.push(`corrections.${key}`); continue; }
    const v = foodValues({ [key]: c["value"] }, dropped)[key];
    if (v === null || v === undefined) continue;
    out[key] = { value: v, reason: aiText(c["reason"]) ?? "" };
  }
  return out as FoodCorrections;
}

/**
 * The answer to «complete this food»: values per 100 for the fields, plus `corrections` for values the model flags as
 * wrong (`{ "fat": { "value": 3, "reason": "…" } }`). Only empty fields and flagged ones become proposals (domain).
 */
export function parseAiFoodFill(text: string): Result<AiParsed<AiFoodFillAnswer>, AiAnswerError> {
  return readFirst(text, (raw) => {
    const dropped: Dropped = [];
    const fill = foodValues(canonical(raw, FOOD_ALIASES), dropped);
    const extra = canonical(raw, { corrections: ["corrections", "correzioni", "fixes", "wrong"] });
    const corrections = readCorrections(extra["corrections"], dropped);
    if (Object.keys(fill).length === 0 && Object.keys(corrections).length === 0) return noShape("food values");
    const answer: AiFoodFillAnswer = { fill, corrections, ...noteFields(raw) };
    const valid = validateFoodFillAnswer(answer);
    return valid.ok ? ok({ answer, dropped }) : err(fromProposalError(valid.error));
  });
}

/** "g", "100 g", "ml", "100ml", "l": the basis of the values; anything else is unreadable (`null`). */
export function basisOf(value: unknown): "g" | "ml" | null {
  const text = typeof value === "string" ? value.trim().toLowerCase().replace(/^(?:per\s*)?100\s*/, "") : "";
  return text === "ml" || text === "l" ? "ml" : text === "g" ? "g" : null;
}

export const IDENTITY_ALIASES = {
  name: ["name", "nome", "productname", "title"],
  brand: ["brand", "marca", "brands"],
  barcode: ["barcode", "ean", "gtin", "code"],
  basis: ["basis", "unit", "unita", "per"],
} as const;

/** The answer to «estimate this food» (from a title) or «read this label» (from a photo). Energy is required. */
export function parseAiFoodEstimate(text: string): Result<AiParsed<AiFoodEstimate>, AiAnswerError> {
  return readFirst(text, (raw) => {
    const dropped: Dropped = [];
    const values = foodValues(canonical(raw, FOOD_ALIASES), dropped);
    const id = canonical(raw, IDENTITY_ALIASES);
    const basis = id["basis"] === undefined || id["basis"] === null || id["basis"] === "" ? "g" : basisOf(id["basis"]);
    if (basis === null) dropped.push("basis");
    const code = typeof id["barcode"] === "number" && Number.isSafeInteger(id["barcode"]) ? String(id["barcode"]) : aiText(id["barcode"]);
    if (Object.keys(values).length === 0) return noShape("food values");
    const answer: AiFoodEstimate = { name: aiText(id["name"]), brand: aiText(id["brand"]), barcode: code, basis: basis ?? "g", values, ...noteFields(raw) };
    const valid = validateFoodEstimate(answer);
    return valid.ok ? ok({ answer, dropped }) : err(fromProposalError(valid.error));
  });
}

const CURRENCY_WORDS: Readonly<Record<string, Currency>> = { "€": "EUR", eur: "EUR", euro: "EUR", euros: "EUR", $: "USD", usd: "USD", "£": "GBP", gbp: "GBP", chf: "CHF" };
const UNIT_WORDS: Readonly<Record<string, AiPriceEstimate["perUnit"]>> = {
  kg: "kg", kilo: "kg", chilo: "kg", g: "g", gr: "g", grams: "g", l: "l", litre: "l", liter: "l", litro: "l", ml: "ml",
  piece: "piece", pieces: "piece", pc: "piece", pcs: "piece", pz: "piece", pezzo: "piece", each: "piece", unit: "piece",
  pack: "pack", package: "pack", confezione: "pack", conf: "pack",
};

/** "1 kg", "kg", "500 g", "per 100 g", { amount, unit }. */
function referenceOf(per: unknown, perAmount: unknown, perUnit: unknown): { amount: number; unit: string } | null {
  if (isPlainObject(per)) return referenceOf(null, per["amount"], per["unit"]);
  if (typeof per === "string") {
    const m = /^\s*(?:per\s+|al\s+|\/\s*)?(\d[\d.,]*)?\s*([a-zà-ú]+)\s*$/i.exec(per);
    if (m === null) return null;
    const unit = UNIT_WORDS[(m[2] ?? "").toLowerCase()];
    const amount = m[1] === undefined ? 1 : aiNumber(m[1]);
    return unit === undefined || amount === null ? null : { amount, unit };
  }
  const unit = typeof perUnit === "string" ? UNIT_WORDS[perUnit.trim().toLowerCase()] : undefined;
  if (unit === undefined) return null;
  const amount = perAmount === undefined || perAmount === null ? 1 : aiNumber(perAmount);
  return amount === null ? null : { amount, unit };
}

/** Major units (2.30) to minor ones (230) without the float error of 2.3 × 100. */
function toMinor(major: number, currency: Currency): number {
  return Math.round(Number((major * minorUnitsPerMajor(currency)).toFixed(6)));
}

export type AiPriceOptions = Readonly<{
  /** The currency to assume when the model names none (the user's own). */
  currency: Currency;
}>;

/** The answer to «average price of this food»: the price, its currency and the reference quantity («2,30 € per 1 kg»). */
export function parseAiPrice(text: string, options: AiPriceOptions): Result<AiParsed<AiPriceEstimate>, AiAnswerError> {
  return readFirst(text, (raw) => {
    const dropped: Dropped = [];
    const f = canonical(raw, {
      price: ["price", "avgprice", "averageprice", "prezzo", "prezzomedio", "amount", "cost"],
      currency: ["currency", "valuta"],
      per: ["per", "reference", "riferimento", "for"],
      perAmount: ["peramount", "referenceamount", "quantity"],
      perUnit: ["perunit", "referenceunit", "unit", "unita"],
    });
    if (!("price" in f)) return noShape("price");
    const major = aiNumber(f["price"], "money");
    if (major === null) return err({ kind: "missing-value", field: "price", message: "The AI gave no readable price" });
    const named = typeof f["currency"] === "string" ? f["currency"].trim() : "";
    const fromText = typeof f["price"] === "string" ? /(€|\$|£|eur|usd|gbp|chf)/i.exec(f["price"])?.[1] ?? "" : "";
    const word = (named || fromText).toLowerCase();
    const currency: Currency | undefined = word === "" ? options.currency : CURRENCY_WORDS[word] ?? (isCurrency(named.toUpperCase()) ? (named.toUpperCase() as Currency) : undefined);
    if (currency === undefined) return err({ kind: "out-of-range", field: "currency", code: "invalid-currency", message: "The AI gave an unknown currency" });
    const per = referenceOf(f["per"], f["perAmount"], f["perUnit"]);
    if (per === null) return err({ kind: "missing-value", field: "per", message: "The AI gave no reference quantity for the price" });
    const answer: AiPriceEstimate = { minor: toMinor(major, currency), currency, perAmount: per.amount, perUnit: per.unit, ...noteFields(raw) };
    const valid = validatePriceEstimate(answer);
    return valid.ok ? ok({ answer, dropped }) : err(fromProposalError(valid.error));
  });
}

const MEAL_ALIASES: Readonly<Record<CheatMealKey, readonly string[]>> = {
  kcal: FOOD_ALIASES.kcal,
  protein: FOOD_ALIASES.protein,
  carbs: FOOD_ALIASES.carbs,
  fat: FOOD_ALIASES.fat,
};
const MAX_ITEMS = 20;

/** The answer to «estimate this meal»: kcal and macros of the whole meal, ranges where the model gives them, the dishes as text. */
export function parseAiCheatMeal(text: string): Result<AiParsed<AiCheatMeal>, AiAnswerError> {
  return readFirst(text, (raw) => {
    const dropped: Dropped = [];
    const fields = canonical(raw, MEAL_ALIASES);
    const rangeFields = canonical(raw, Object.fromEntries(Object.entries(MEAL_ALIASES).map(([k, names]) => [k, names.flatMap((n) => [`${n}range`, `${n}interval`])])));
    const bounds = canonical(raw, Object.fromEntries(Object.entries(MEAL_ALIASES).flatMap(([k, names]) => [[`${k}Min`, names.map((n) => `${n}min`)], [`${k}Max`, names.map((n) => `${n}max`)]])));
    const values: Partial<Record<CheatMealKey, number>> = {};
    const ranges: Partial<Record<CheatMealKey, ValueRange>> = {};
    for (const key of Object.keys(MEAL_ALIASES) as CheatMealKey[]) {
      const kind = key === "kcal" ? "energy" : "mass";
      const point = aiNumber(fields[key], kind);
      const range = aiRange(rangeFields[key], kind) ?? aiRange(fields[key], kind) ?? aiRange([bounds[`${key}Min`], bounds[`${key}Max`]], kind);
      if (point !== null) values[key] = point;
      if (range !== null) ranges[key] = range;
      if (point === null && range === null && fields[key] !== undefined && fields[key] !== null) dropped.push(key);
    }
    if (Object.keys(values).length === 0 && Object.keys(ranges).length === 0) return noShape("meal values");
    const extra = canonical(raw, { name: ["name", "nome", "title", "dish"], items: ["items", "dishes", "piatti", "foods"] });
    const items = Array.isArray(extra["items"]) ? extra["items"].slice(0, MAX_ITEMS).map(aiText).filter((t): t is string => t !== null) : [];
    const answer: AiCheatMeal = { name: aiText(extra["name"]), items, values, ranges, ...noteFields(raw) };
    const valid = validateCheatMeal(answer);
    return valid.ok ? ok({ answer, dropped }) : err(fromProposalError(valid.error));
  });
}

// ---------------------------------------------------------------- several services in order

/** One try of one service, in the user's order: what it gave, already read with one of the parsers above. */
export type AiAttempt<T> = Readonly<{ provider: string; model: string; result: Result<T, AiError> }>;
export type AiTried = Readonly<{ provider: string; model: string; outcome: "ok" | AiError["kind"] }>;
export type AiPick<T> = Readonly<{ value: T; provider: string; model: string; tried: readonly AiTried[] }>;
export type AiFailure = Readonly<{ error: AiError; tried: readonly AiTried[] }>;

/** After this failure, ask the next service? Everything but the user stopping it passes the question on. */
export function shouldTryNext(error: AiError): boolean {
  return error.kind !== "aborted";
}

/**
 * Which result to use from tries made in the user's order: the first good one. With none: no try at all = no service
 * set up; stopped by the user = stopped; every try failing the same way = that error (e.g. every key out of quota);
 * otherwise the error of the last try. `tried` says what happened to each, for the details of the message.
 */
export function pickAiResult<T>(attempts: readonly AiAttempt<T>[]): Result<AiPick<T>, AiFailure> {
  const tried: AiTried[] = [];
  for (const a of attempts) {
    tried.push({ provider: oneLine(a.provider), model: oneLine(a.model), outcome: a.result.ok ? "ok" : a.result.error.kind });
    if (a.result.ok) return ok({ value: a.result.value, provider: a.provider, model: a.model, tried });
  }
  const errors = attempts.flatMap((a) => (a.result.ok ? [] : [a.result.error]));
  const last = errors[errors.length - 1];
  if (last === undefined) return err({ error: { kind: "no-service", message: "Add an AI service in Settings first" }, tried });
  const aborted = errors.find((e) => e.kind === "aborted");
  if (aborted !== undefined) return err({ error: aborted, tried });
  const same = errors.every((e) => e.kind === last.kind);
  if (same && last.kind === "rate-limited") return err({ error: { kind: "rate-limited", message: "Every AI service is out of quota right now: try later or add another key" }, tried });
  return err({ error: same ? (errors[0] ?? last) : last, tried });
}
