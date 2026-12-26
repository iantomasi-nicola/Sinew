import { OFF_CACHE_COLLECTION } from "./local-names";
import { z } from "zod";
import { err, normalizeBarcode, normalizeName, ok, type BarcodeError, type OffNutrients, type OffProduct, type Result } from "@sinew/domain";
import type { Json } from "./json";
import { describeIssues, type CollectionSchemas } from "./record";
import { fail, parseWith, viaFactory } from "./domain-records";

/**
 * Open Food Facts at the edge: what the API sends is untrusted. It is read through Zod into the plain
 * `OffProduct` of the domain, a failure is a value with a one-line message (never an exception), and what has
 * been fetched is kept in a local cache with a time to live. No network here: the caller fetches and hands over
 * the status and the text.
 */

// ---------------------------------------------------------------- errors

/** Why a call to Open Food Facts gave no product. `message` is one line for a log or a toast; the UI chooses its own words from `kind`. */
export type OffError =
  | Readonly<{ kind: "network"; message: string }>
  | Readonly<{ kind: "not-found"; message: string }>
  | Readonly<{ kind: "rate-limited"; message: string; retryAfterSeconds: number | null }>
  | Readonly<{ kind: "server"; message: string; status: number }>
  | Readonly<{ kind: "http"; message: string; status: number }>
  | Readonly<{ kind: "invalid-json"; message: string }>
  | Readonly<{ kind: "invalid-payload"; message: string }>;

const MAX_MESSAGE = 200;
/** Whatever the text, one line of bounded length. */
export function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_MESSAGE ? `${flat.slice(0, MAX_MESSAGE - 1)}…` : flat;
}

/** No answer at all: offline, DNS, timeout, aborted. */
export const offNetworkError = (detail?: string): OffError => ({ kind: "network", message: oneLine(detail === undefined || detail === "" ? "Open Food Facts could not be reached" : `Open Food Facts could not be reached: ${detail}`) });

const MAX_RETRY_SECONDS = 86_400;
function retryAfterSeconds(header: string | null | undefined): number | null {
  if (header === null || header === undefined || !/^\s*\d{1,9}\s*$/.test(header)) return null;
  const seconds = Number(header);
  return seconds > MAX_RETRY_SECONDS ? MAX_RETRY_SECONDS : seconds;
}

/** The error for an HTTP status that is not a success. `retryAfter` is the raw `Retry-After` header; only a number of seconds is understood. */
export function offHttpError(status: number, retryAfter?: string | null): OffError {
  if (status === 404) return { kind: "not-found", message: "Product not found on Open Food Facts" };
  if (status === 429) return { kind: "rate-limited", message: "Open Food Facts asked to slow down (HTTP 429)", retryAfterSeconds: retryAfterSeconds(retryAfter) };
  if (status >= 500) return { kind: "server", status, message: `Open Food Facts is not working right now (HTTP ${status})` };
  return { kind: "http", status, message: `Open Food Facts refused the request (HTTP ${status})` };
}

export function parseOffJson(text: string): Result<unknown, OffError> {
  try {
    return ok(JSON.parse(text) as unknown);
  } catch {
    return err({ kind: "invalid-json", message: "Open Food Facts sent text that is not JSON" });
  }
}

const invalidPayload = (reason: string): OffError => ({ kind: "invalid-payload", message: oneLine(`Unexpected answer from Open Food Facts: ${reason}`) });

/** A transient failure: asking again later may work. A 404 is an answer, not a failure. */
export const isTransientOffError = (e: OffError): boolean => e.kind === "network" || e.kind === "rate-limited" || e.kind === "server";

// ---------------------------------------------------------------- reading the API

/** OFF sends numbers as numbers, as strings ("12.5", "12,5"), as "" or not at all. Anything else is "not stated". */
const NUMBER_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
export function looseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim().replace(",", ".");
  if (!NUMBER_TEXT.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
const loose = z.unknown().optional().transform(looseNumber);

const looseText = z.unknown().optional().transform((v): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
});

/** A code can arrive as a string or, from some endpoints, as a number. */
const looseCode = z.unknown().optional().transform((v): string | null => {
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return String(v);
  return looseText.parse(v);
});

/** A picture address is kept as sent (bounded): the domain decides whether it is an Open Food Facts one. */
const MAX_URL = 500;
const looseUrl = looseText.transform((t) => (t === null ? null : t.slice(0, MAX_URL)));

/** Country tags (`en:united-states`): a bounded list of short texts; anything else is "not stated". */
const CountriesSchema = z.array(z.string().max(100)).max(300);
const looseCountries = z.unknown().optional().transform((v) => {
  const tags = CountriesSchema.safeParse(v);
  return tags.success && tags.data.length > 0 ? tags.data : null;
});

const RawNutrimentsSchema = z.object({
  "energy-kcal_100g": loose,
  "energy-kj_100g": loose,
  energy_100g: loose,
  proteins_100g: loose,
  carbohydrates_100g: loose,
  "carbohydrates-total_100g": loose,
  fat_100g: loose,
  fiber_100g: loose,
  sugars_100g: loose,
  "saturated-fat_100g": loose,
  salt_100g: loose,
  sodium_100g: loose,
});

const NO_NUTRIMENTS = RawNutrimentsSchema.parse({});

export const RawOffProductSchema = z.object({
  code: looseCode,
  product_name: looseText,
  product_name_it: looseText,
  product_name_en: looseText,
  brands: looseText,
  nutriments: z.unknown().optional().transform((v) => { const r = RawNutrimentsSchema.safeParse(v); return r.success ? r.data : NO_NUTRIMENTS; }),
  serving_quantity: loose,
  product_quantity: loose,
  product_quantity_unit: looseText,
  quantity: looseText,
  nutriscore_grade: looseText,
  nova_group: z.unknown().optional().transform((v) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 4 ? v : null)),
  additives_tags: looseCountries,
  countries_tags: looseCountries,
  image_front_small_url: looseUrl,
  image_front_url: looseUrl,
  image_url: looseUrl,
});
type RawOffProduct = z.infer<typeof RawOffProductSchema>;

export type OffParseOptions = Readonly<{
  /** Whose product name wins when OFF has several. Default `it`. */
  language?: "it" | "en";
}>;

const FACTORS: Readonly<Record<string, { readonly basis: "g" | "ml"; readonly factor: number }>> = {
  g: { basis: "g", factor: 1 },
  kg: { basis: "g", factor: 1000 },
  ml: { basis: "ml", factor: 1 },
  cl: { basis: "ml", factor: 10 },
  dl: { basis: "ml", factor: 100 },
  l: { basis: "ml", factor: 1000 },
};
const QUANTITY_TEXT = /^(?:(\d{1,3})\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|cl|dl|l)\b/i;
const MAX_PACK = 100_000;

/** The basis (per 100 g or per 100 ml) and the pack size in that unit, from `product_quantity` + its unit or from the text "6 x 33 cl". */
function packOf(raw: RawOffProduct): { basis: "g" | "ml"; packAmount: number | null } {
  const unit = raw.product_quantity_unit === null ? undefined : FACTORS[raw.product_quantity_unit.toLowerCase()];
  const fromText = raw.quantity === null ? null : QUANTITY_TEXT.exec(raw.quantity);
  const textUnit = fromText === null ? undefined : FACTORS[(fromText[3] ?? "").toLowerCase()];
  const basis = unit?.basis ?? textUnit?.basis ?? "g";
  let amount: number | null = null;
  if (raw.product_quantity !== null && raw.product_quantity > 0) amount = raw.product_quantity * (unit?.factor ?? 1);
  else if (fromText !== null && textUnit !== undefined) {
    const each = looseNumber(fromText[2]);
    if (each !== null) amount = each * textUnit.factor * (fromText[1] === undefined ? 1 : Number(fromText[1]));
  }
  return { basis, packAmount: amount !== null && amount > 0 && amount <= MAX_PACK ? amount : null };
}

const MAX_TEXT = 200;
const MAX_GRADE = 32;
const cut = (t: string | null): string | null => (t === null ? null : t.slice(0, MAX_TEXT));

function toOffProduct(raw: RawOffProduct, fallbackCode: string | null, options: OffParseOptions): Result<OffProduct, string> {
  const code = raw.code ?? fallbackCode;
  if (code === null) return fail("code", "the product has no barcode");
  const language = options.language ?? "it";
  const name = (language === "it" ? raw.product_name_it ?? raw.product_name ?? raw.product_name_en : raw.product_name_en ?? raw.product_name ?? raw.product_name_it);
  const n = raw.nutriments;
  const nutrients: OffNutrients = {
    energyKcal: n["energy-kcal_100g"],
    energyKj: n["energy-kj_100g"] ?? n.energy_100g,
    protein: n.proteins_100g,
    carbs: n.carbohydrates_100g,
    ...(n["carbohydrates-total_100g"] === null ? {} : { carbsTotal: n["carbohydrates-total_100g"] }),
    fat: n.fat_100g,
    fibre: n.fiber_100g,
    sugars: n.sugars_100g,
    saturated: n["saturated-fat_100g"],
    salt: n.salt_100g,
    sodium: n.sodium_100g,
  };
  const { basis, packAmount } = packOf(raw);
  const serving = raw.serving_quantity !== null && raw.serving_quantity > 0 && raw.serving_quantity <= MAX_PACK ? raw.serving_quantity : null;
  const brand = raw.brands === null ? null : (raw.brands.split(",")[0] ?? "").trim();
  const hasImages = raw.image_front_small_url !== null || raw.image_front_url !== null || raw.image_url !== null;
  return ok({
    code: code.slice(0, 32),
    name: cut(name),
    brand: brand === null || brand === "" ? null : brand.slice(0, MAX_TEXT),
    basis,
    nutrients,
    servingAmount: serving,
    packAmount,
    // Only what the product sent is carried: a product without these fields is the same value as before they existed.
    ...(raw.nutriscore_grade === null ? {} : { nutriScoreGrade: raw.nutriscore_grade.slice(0, MAX_GRADE).toLowerCase() }),
    ...(raw.nova_group === null ? {} : { novaGroup: raw.nova_group as 1 | 2 | 3 | 4 }),
    ...(raw.additives_tags === null ? {} : { additives: raw.additives_tags }),
    ...(raw.countries_tags === null ? {} : { countries: raw.countries_tags }),
    ...(hasImages ? { images: { frontSmall: raw.image_front_small_url, front: raw.image_front_url, image: raw.image_url } } : {}),
  });
}

const isObject = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * A single-product answer (`/api/v2/product/<code>`): `{ status: 1, code, product: {...} }`, or `status: 0` for a product
 * OFF does not have. Fields that are missing or oddly typed become `null`; fields nobody asked for are ignored.
 */
export function parseOffProduct(raw: unknown, options: OffParseOptions = {}): Result<OffProduct, OffError> {
  if (!isObject(raw)) return err(invalidPayload("not an object"));
  const status = looseNumber(raw["status"]);
  if (status === 0 || (raw["product"] === undefined && /not found/i.test(typeof raw["status_verbose"] === "string" ? raw["status_verbose"] : ""))) return err(offHttpError(404));
  const product = raw["product"];
  if (!isObject(product)) return err(invalidPayload("no product in the answer"));
  const parsed = RawOffProductSchema.safeParse(product);
  if (!parsed.success) return err(invalidPayload(describeIssues(parsed.error)));
  const fallback = looseCode.parse(raw["code"]);
  const made = toOffProduct(parsed.data, fallback, options);
  return made.ok ? made : err(invalidPayload(made.error));
}

export type OffSearchResult = Readonly<{
  products: readonly OffProduct[];
  /** Entries of the answer that could not be read (no code or no name); the rest is still returned. */
  skipped: number;
}>;

const MAX_RESULTS = 100;

/**
 * A search answer: `{ products: [...] }` (classic search) or `{ hits: [...] }` (search-a-licious). A product without
 * a code or a name is skipped and counted; one bad entry never hides the others. An empty list is a valid answer.
 */
export function parseOffSearch(raw: unknown, options: OffParseOptions = {}): Result<OffSearchResult, OffError> {
  if (!isObject(raw)) return err(invalidPayload("not an object"));
  const list = Array.isArray(raw["hits"]) ? (raw["hits"] as readonly unknown[]) : Array.isArray(raw["products"]) ? (raw["products"] as readonly unknown[]) : null;
  if (list === null) return err(invalidPayload("no list of products"));
  const products: OffProduct[] = [];
  let skipped = 0;
  for (const item of list.slice(0, MAX_RESULTS)) {
    const parsed = RawOffProductSchema.safeParse(item);
    const made = parsed.success ? toOffProduct(parsed.data, null, options) : null;
    if (made !== null && made.ok && made.value.name !== null) products.push(made.value);
    else skipped += 1;
  }
  return ok({ products, skipped: skipped + (list.length > MAX_RESULTS ? list.length - MAX_RESULTS : 0) });
}

/** What the caller got from `fetch`: the status, the body as text, and the `Retry-After` header if any. */
export type OffHttpResponse = Readonly<{ status: number; text: string; retryAfter?: string | null }>;

function bodyOf(res: OffHttpResponse): Result<unknown, OffError> {
  // OFF answers 404 with a JSON body for an unknown product: the status already says it.
  if (res.status < 200 || res.status > 299) return err(offHttpError(res.status, res.retryAfter));
  return parseOffJson(res.text);
}

export function readOffProductResponse(res: OffHttpResponse, options: OffParseOptions = {}): Result<OffProduct, OffError> {
  const body = bodyOf(res);
  return body.ok ? parseOffProduct(body.value, options) : body;
}

export function readOffSearchResponse(res: OffHttpResponse, options: OffParseOptions = {}): Result<OffSearchResult, OffError> {
  const body = bodyOf(res);
  return body.ok ? parseOffSearch(body.value, options) : body;
}

// ---------------------------------------------------------------- local cache

export { OFF_CACHE_COLLECTION };

/** How long an answer is trusted. A product changes rarely; "not found" may change when someone adds it; a search is cheap to repeat. */
export const OFF_TTL_MS = { product: 7 * 86_400_000, notFound: 86_400_000, search: 10 * 60_000 } as const;

export type OffCacheValue =
  | Readonly<{ kind: "product"; product: OffProduct }>
  | Readonly<{ kind: "not-found" }>
  | Readonly<{ kind: "search"; products: readonly OffProduct[] }>;

/** `key` is `offProductKey(barcode)` or `offSearchKey(query)`; `fetchedAt` is epoch ms from the caller's clock. */
export type OffCacheEntry = Readonly<{ key: string; fetchedAt: number; value: OffCacheValue }>;

const MAX_KEY = 120;

/** One key per product: the normalised barcode, so EAN-13 and UPC-A of the same product share an entry. */
export function offProductKey(code: string): Result<string, BarcodeError> {
  const normal = normalizeBarcode(code);
  return normal.ok ? ok(`product:${normal.value}`) : normal;
}

/** One key per search: lower case, no accents or punctuation, single spaces. Word order is kept (it changes the ranking). `null` for an empty query. */
export function offSearchKey(query: string): string | null {
  const words = normalizeName(query).slice(0, MAX_KEY);
  return words === "" ? null : `search:${words}`;
}

export type CacheLookup =
  | Readonly<{ state: "fresh"; entry: OffCacheEntry }>
  /** Older than the time to live (or from a clock that is ahead of ours): worth showing only if the network fails. */
  | Readonly<{ state: "stale"; entry: OffCacheEntry }>
  | Readonly<{ state: "miss" }>;

export function cacheLookup(entries: readonly OffCacheEntry[], key: string, nowMs: number, ttlMs: number): CacheLookup {
  let best: OffCacheEntry | undefined;
  for (const entry of entries) if (entry.key === key && (best === undefined || entry.fetchedAt > best.fetchedAt)) best = entry;
  if (best === undefined) return { state: "miss" };
  const age = nowMs - best.fetchedAt;
  return age >= 0 && age < ttlMs ? { state: "fresh", entry: best } : { state: "stale", entry: best };
}

export const DEFAULT_MAX_CACHE_ENTRIES = 200;

/**
 * The cache with `entry` in it (replacing the one with the same key). Beyond `maxEntries` the oldest are dropped;
 * their keys are returned so the caller can delete those records. The entry just written is never the one dropped. The input list is not changed.
 */
export function cachePut(entries: readonly OffCacheEntry[], entry: OffCacheEntry, maxEntries: number = DEFAULT_MAX_CACHE_ENTRIES): Readonly<{ entries: readonly OffCacheEntry[]; evicted: readonly string[] }> {
  const others = entries.filter((e) => e.key !== entry.key).sort((a, b) => a.fetchedAt - b.fetchedAt);
  const room = (maxEntries >= 1 ? Math.floor(maxEntries) : 1) - 1;
  const dropped = others.slice(0, Math.max(0, others.length - room));
  const retained = others.slice(dropped.length);
  return { entries: [...retained, entry].sort((a, b) => a.fetchedAt - b.fetchedAt), evicted: dropped.map((e) => e.key) };
}

/**
 * A record id (lower-case UUID) derived from the key, so the same key is always the same record on every device.
 * Not cryptographic: the key is stored inside the entry and checked on lookup, so a collision is only a miss.
 */
export function cacheRecordId(key: string): string {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  const lanes = seeds.map((seed) => {
    let h = seed >>> 0;
    for (let i = 0; i < key.length; i++) {
      h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
      h = (h ^ (h >>> 15)) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  });
  const hex = lanes.join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ---------------------------------------------------------------- cache records

const nullableNumber = z.number().nullable();
const OffProductDataSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().nullable(),
  brand: z.string().nullable(),
  basis: z.enum(["g", "ml"]),
  nutrients: z.object({
    energyKcal: nullableNumber, energyKj: nullableNumber, protein: nullableNumber, carbs: nullableNumber, carbsTotal: nullableNumber.optional(), fat: nullableNumber,
    fibre: nullableNumber, sugars: nullableNumber, saturated: nullableNumber, salt: nullableNumber, sodium: nullableNumber,
  }),
  servingAmount: nullableNumber,
  packAmount: nullableNumber,
  nutriScoreGrade: z.string().max(MAX_GRADE).nullish(),
  countries: CountriesSchema.nullish(),
  novaGroup: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullish(),
  additives: CountriesSchema.nullish(),
  images: z.object({ frontSmall: z.string().max(MAX_URL).nullable(), front: z.string().max(MAX_URL).nullable(), image: z.string().max(MAX_URL).nullable() }).nullish(),
});

export const OffCacheDataSchema = z.object({
  key: z.string().min(1).max(MAX_KEY + 16),
  fetchedAt: z.number().int().nonnegative(),
  value: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("product"), product: OffProductDataSchema }),
    z.object({ kind: z.literal("not-found") }),
    z.object({ kind: z.literal("search"), products: z.array(OffProductDataSchema).max(MAX_RESULTS) }),
  ]),
});

const nutrientsToData = ({ carbsTotal, ...rest }: OffNutrients): Json => ({ ...rest, ...(carbsTotal === undefined || carbsTotal === null ? {} : { carbsTotal }) });

const productToData = (p: OffProduct): Json => ({
  code: p.code, name: p.name, brand: p.brand, basis: p.basis,
  nutrients: nutrientsToData(p.nutrients),
  servingAmount: p.servingAmount, packAmount: p.packAmount,
  ...(p.nutriScoreGrade === undefined || p.nutriScoreGrade === null ? {} : { nutriScoreGrade: p.nutriScoreGrade }),
  ...(p.countries === undefined || p.countries === null ? {} : { countries: [...p.countries] }),
  ...(p.novaGroup === undefined || p.novaGroup === null ? {} : { novaGroup: p.novaGroup }),
  ...(p.additives === undefined || p.additives === null ? {} : { additives: [...p.additives] }),
  ...(p.images === undefined || p.images === null ? {} : { images: { frontSmall: p.images.frontSmall, front: p.images.front, image: p.images.image } }),
});

export function offCacheToData(entry: OffCacheEntry): Json {
  const v = entry.value;
  const value: Json = v.kind === "product" ? { kind: "product", product: productToData(v.product) } : v.kind === "not-found" ? { kind: "not-found" } : { kind: "search", products: v.products.map(productToData) };
  return { key: entry.key, fetchedAt: entry.fetchedAt, value };
}

export function offCacheFromData(data: unknown): Result<OffCacheEntry, string> {
  const parsed = parseWith(OffCacheDataSchema, data);
  if (!parsed.ok) return parsed;
  const { key, fetchedAt, value } = parsed.value;
  return ok({ key, fetchedAt, value });
}

/** Registered apart from the domain collections: the app decides whether and how the cache is stored (see the claim notes). */
export const OFF_COLLECTION_SCHEMAS: CollectionSchemas = {
  [OFF_CACHE_COLLECTION]: viaFactory(offCacheFromData),
};
