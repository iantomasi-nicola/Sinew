import type { CarbsOfRecord, MicroKey, NutrientKey, ReferenceDataType } from "@sinew/domain";
import { err, MICRO_UNITS, netCarbs, ok, REFERENCE_DATA_TYPES, type Result } from "@sinew/domain";
import { retinolEquivalents } from "@sinew/science";
import { MEGABYTE, readTextUpTo } from "../../../net/read-text";
import { SEARCH_CACHE_DAYS, type SearchCache } from "./search-cache";

/*
  USDA FoodData Central, read from the browser. `ReferenceClient` is the port the screens depend on: tests hand them a
  fake and never touch the network. The real client reads the person's free key from the device secrets at the moment of
  each call (without one it uses the shared DEMO_KEY and says so), asks only for Foundation (laboratory analyses) and SR
  Legacy (reference tables), and turns every failure into one readable kind. The text of a failure from the service is
  never shown. The shape of the answer was observed on a real answer (see docs/SCIENTIFIC_METHODS.md).
*/

export const FDC_HOST = "https://api.nal.usda.gov";
/** Name of the device secret that holds the person's FoodData Central key. */
export const FDC_SECRET = "reference.fdc.key";
/** The key everybody shares: 30 requests an hour and 50 a day per address, enough to try, not to use every day. */
export const FDC_DEMO_KEY = "DEMO_KEY";
/** Where the person gets a key, free (api.data.gov). */
export const FDC_KEY_PAGE = "https://fdc.nal.usda.gov/api-key.html";

const SEARCH_PAGE_SIZE = 8;
/** How many records `/foods` gives in one request, by its specification. */
const RECORDS_PER_REQUEST = 20;
const RECORD_ID = /^[1-9][0-9]{0,11}$/;
const DEFAULT_TIMEOUT_MS = 12_000;
const MAX_ANSWER_BYTES = 8 * MEGABYTE;
const KJ_PER_KCAL = 4.184;
/** Table salt is 39.34 % sodium by weight: salt (g) = sodium (g) × 2.5 (the formula of EU 1169/2011 annex I). */
const SALT_PER_SODIUM = 2.5;

/** `offline`: the device says it has no connection. `network`: it says it has one, yet the request did not arrive (an extension, a filter, a firewall, the network). */
export type ReferenceErrorKind = "rate-limited" | "auth" | "server" | "offline" | "network" | "timeout" | "aborted" | "invalid";
export interface ReferenceError {
  readonly kind: ReferenceErrorKind;
  /** For a request that did not arrive: the name of the error the browser raised (for example `TypeError`), shown small so it can be copied. */
  readonly detail?: string;
  /** Whether the shared DEMO_KEY was in use: the message then says the limit is the shared one. */
  readonly demoKey: boolean;
}

/** What was worked out rather than read: shown to the person so nothing looks more direct than it is. */
export type DerivedNote = "kcal-from-kj" | "kcal-atwater" | "salt-from-sodium" | "carbs-net-of-fibre" | "carbs-may-include-fibre";

/** One record of the database, with the values per 100 g that could be read. A value the record does not have is absent (unknown, never 0). */
export interface ReferenceCandidate {
  readonly id: string;
  readonly name: string;
  readonly dataType: ReferenceDataType;
  readonly per100: Readonly<Partial<Record<NutrientKey, number>>>;
  readonly derived: readonly DerivedNote[];
  /** Vitamins and minerals per 100 g, in the units of `MICRO_UNITS`. */
  readonly micros: Readonly<Partial<Record<MicroKey, number>>>;
}

export interface ReferenceClient {
  /** Records for a search text (English), most relevant first. */
  search(query: string, signal?: AbortSignal): Promise<Result<readonly ReferenceCandidate[], ReferenceError>>;
  /** The density (g per ml) of one record, from the portions of that same record; `null` when the record does not give it reliably (SNW-2515). */
  density(id: string, signal?: AbortSignal): Promise<Result<number | null, ReferenceError>>;
  /** Total carbohydrates and fibre per 100 g of some records, by id (SNW-2904). A record the database no longer has is not in the map. */
  carbs(ids: readonly string[], signal?: AbortSignal): Promise<Result<ReadonlyMap<string, CarbsOfRecord>, ReferenceError>>;
  /** Whether the shared DEMO_KEY would be used now. */
  usesDemoKey(): Promise<boolean>;
}

// ---------------------------------------------------------------- reading an answer

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Rounded as the databases print them: three decimals at most. */
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const round1 = (n: number): number => Math.round(n * 10) / 10;

interface Reading {
  readonly number: string;
  readonly unit: string;
  readonly value: number;
}

/**
 * The nutrients of a record, in the three shapes the service writes them: `nutrientNumber/unitName/value` in a search, `number/unitName/amount` in
 * a short record, `nutrient: { number, unitName }` with `amount` in a full one (the last two from the official specification, fdc_api.yaml 1.0.0).
 */
function readings(raw: unknown): readonly Reading[] {
  if (!Array.isArray(raw)) return [];
  const out: Reading[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const nutrient = isRecord(item["nutrient"]) ? item["nutrient"] : item;
    const number = nutrient["nutrientNumber"] ?? nutrient["number"];
    const unit = nutrient["unitName"];
    const value = item["value"] ?? item["amount"];
    if ((typeof number !== "string" && typeof number !== "number") || typeof unit !== "string" || typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
    out.push({ number: String(number), unit: unit.toUpperCase(), value });
  }
  return out;
}

/**
 * The values per 100 g from the nutrients of one record. Energy is taken in kcal (number 208; only if absent the
 * Atwater energies 958/957 in kcal, then kJ divided by 4.184), never a kJ value read as kcal. The record's
 * carbohydrate is «by difference» (205) and INCLUDES fibre (291), while Sinew, like European labels, counts it without: fibre is
 * taken away, or the doubt is declared when the record has no fibre. Sugars 269 (269.3 in Foundation), saturated fat 606, salt from sodium (307, mg).
 */
export function per100FromNutrients(raw: unknown): { readonly per100: Partial<Record<NutrientKey, number>>; readonly derived: readonly DerivedNote[] } {
  const list = readings(raw);
  const find = (numbers: readonly string[], unit: string): number | null => {
    for (const number of numbers) {
      const hit = list.find((r) => r.number === number && r.unit === unit);
      if (hit !== undefined) return hit.value;
    }
    return null;
  };
  const per100: Partial<Record<NutrientKey, number>> = {};
  const derived: DerivedNote[] = [];
  const grams: readonly (readonly [NutrientKey, readonly string[]])[] = [
    ["protein", ["203"]],
    ["carbs", ["205"]],
    ["fat", ["204"]],
    ["fibre", ["291"]],
    ["sugars", ["269", "269.3"]],
    ["saturated", ["606"]],
  ];
  for (const [key, numbers] of grams) {
    const value = find(numbers, "G");
    if (value !== null) per100[key] = round3(value);
  }
  if (per100.carbs !== undefined) {
    if (per100.fibre === undefined) derived.push("carbs-may-include-fibre");
    else if (per100.fibre > 0) {
      per100.carbs = netCarbs(per100.carbs, per100.fibre);
      derived.push("carbs-net-of-fibre");
    }
  }
  const kcal = find(["208"], "KCAL");
  const atwater = find(["958", "957"], "KCAL");
  const kj = find(["268"], "KJ");
  if (kcal !== null) per100.kcal = round1(kcal);
  else if (atwater !== null) {
    per100.kcal = round1(atwater);
    derived.push("kcal-atwater");
  } else if (kj !== null) {
    per100.kcal = round1(kj / KJ_PER_KCAL);
    derived.push("kcal-from-kj");
  }
  const sodium = find(["307"], "MG");
  if (sodium !== null) {
    per100.salt = round3((sodium * SALT_PER_SODIUM) / 1000);
    derived.push("salt-from-sodium");
  }
  return { per100, derived };
}

/** Nutrient numbers of FoodData Central, checked in its own `nutrient.csv` and on a real answer (24/12/2026). Vitamin D is 328 (µg), not 324 (IU); folate is 435 (dietary folate equivalents). */
const MICRO_NUMBERS: Readonly<Record<Exclude<MicroKey, "vitaminA">, string>> = {
  calcium: "301",
  iron: "303",
  magnesium: "304",
  phosphorus: "305",
  potassium: "306",
  zinc: "309",
  copper: "312",
  iodine: "314",
  selenium: "317",
  vitaminC: "401",
  vitaminB2: "405",
  vitaminB6: "415",
  vitaminB12: "418",
  vitaminD: "328",
  vitaminE: "323",
  vitaminK: "430",
  folate: "435",
};
const FDC_UNIT = { mg: "MG", "µg": "UG" } as const;

/**
 * The vitamins and minerals of a record, only in the unit expected. Vitamin A is worked out as EFSA counts it (retinol equivalents), from
 * retinol 319, beta-carotene 321, alpha-carotene 322 and beta-cryptoxanthin 334: with one of them missing it stays unknown.
 */
export function microsFromNutrients(raw: unknown): Readonly<Partial<Record<MicroKey, number>>> {
  const list = readings(raw);
  const find = (number: string, unit: string): number | undefined => list.find((r) => r.number === number && r.unit === unit)?.value;
  const out: Partial<Record<MicroKey, number>> = {};
  for (const [key, number] of Object.entries(MICRO_NUMBERS) as [Exclude<MicroKey, "vitaminA">, string][]) {
    const value = find(number, FDC_UNIT[MICRO_UNITS[key]]);
    if (value !== undefined) out[key] = round3(value);
  }
  const [retinol, beta, alpha, crypto] = ["319", "321", "322", "334"].map((n) => find(n, "UG"));
  if (retinol !== undefined && beta !== undefined && alpha !== undefined && crypto !== undefined) out.vitaminA = round3(retinolEquivalents(retinol, beta, alpha + crypto));
  return out;
}

/** The records of a search answer that can be used: a real id, a name, a reference data type and an energy value. The others are left out. */
export function candidatesFromSearch(body: unknown): readonly ReferenceCandidate[] {
  if (!isRecord(body) || !Array.isArray(body["foods"])) return [];
  const out: ReferenceCandidate[] = [];
  for (const food of body["foods"]) {
    if (!isRecord(food)) continue;
    const id = food["fdcId"];
    const name = food["description"];
    const dataType = food["dataType"];
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || typeof name !== "string" || name.trim() === "") continue;
    const type = REFERENCE_DATA_TYPES.find((t) => t === dataType);
    if (type === undefined) continue;
    const { per100, derived } = per100FromNutrients(food["foodNutrients"]);
    if (per100.kcal === undefined) continue;
    out.push({ id: String(id), name: name.trim().slice(0, 200), dataType: type, per100, derived, micros: microsFromNutrients(food["foodNutrients"]) });
  }
  return out;
}

/** The carbohydrates «by difference» (205, fibre inside) and the fibre (291) of every record of a `/foods` answer, by id. */
export function carbsFromRecords(body: unknown): ReadonlyMap<string, CarbsOfRecord> {
  const out = new Map<string, CarbsOfRecord>();
  if (!Array.isArray(body)) return out;
  for (const food of body) {
    if (!isRecord(food) || typeof food["fdcId"] !== "number") continue;
    const list = readings(food["foodNutrients"]);
    const grams = (number: string): number | null => list.find((r) => r.number === number && r.unit === "G")?.value ?? null;
    out.set(String(food["fdcId"]), { total: grams("205"), fibre: grams("291") });
  }
  return out;
}

// ---------------------------------------------------------------- density

/**
 * Millilitres of the volume units that FoodData Central uses in its portions. US customary, as USDA does: the cup is 236.5882365 ml
 * (a whole-milk portion of 244 g gives 1.031 g/ml, the known 1.03; a 240 ml cup would give 1.017), the fluid ounce 29.5735295625 ml
 * (1 gal = 3.785411784 l by definition, 128 fl oz), tablespoon = 1/2 fl oz, teaspoon = 1/6 fl oz.
 */
const FL_OZ_ML = 29.5735295625;
const VOLUME_ML: Readonly<Record<string, number>> = {
  cup: 8 * FL_OZ_ML,
  "fl oz": FL_OZ_ML,
  tbsp: FL_OZ_ML / 2,
  tablespoon: FL_OZ_ML / 2,
  tsp: FL_OZ_ML / 6,
  teaspoon: FL_OZ_ML / 6,
  ml: 1,
  milliliter: 1,
};
/** Portions of one record may differ by rounding (a tablespoon is printed to the gram); more than this means two different things were measured. */
const DENSITY_AGREEMENT = 0.05;
/** Nothing edible is lighter than 0.2 or heavier than 3 g/ml: outside that the record is read wrongly. */
const DENSITY_RANGE = [0.2, 3] as const;

/**
 * The density of a food in g/ml from the portions that its own FoodData Central record gives for a volume: gram weight ÷
 * (amount × millilitres of the unit). Only portions that are exactly a cup, a fluid ounce, a tablespoon, a teaspoon or a millilitre count
 * («cup, chopped» is bulk, not liquid volume). The portion with the biggest volume leads (it has the least rounding); if any other
 * differs from it by more than 5 % the record is ambiguous and the density stays unknown (`null`), never guessed.
 */
export function densityFromPortions(food: unknown): number | null {
  if (!isRecord(food) || !Array.isArray(food["foodPortions"])) return null;
  const found: { readonly ml: number; readonly density: number }[] = [];
  for (const item of food["foodPortions"]) {
    if (!isRecord(item)) continue;
    const amount = item["amount"];
    const grams = item["gramWeight"];
    if (typeof amount !== "number" || typeof grams !== "number" || !(amount > 0) || !(grams > 0)) continue;
    const unit = isRecord(item["measureUnit"]) ? item["measureUnit"] : {};
    const words = [item["modifier"], item["portionDescription"], unit["name"], unit["abbreviation"]];
    const name = words.map((w) => (typeof w === "string" ? w.trim().toLowerCase() : "")).find((w) => VOLUME_ML[w] !== undefined);
    if (name === undefined) continue;
    const ml = amount * (VOLUME_ML[name] ?? 0);
    found.push({ ml, density: grams / ml });
  }
  const lead = found.reduce<(typeof found)[number] | null>((best, f) => (best === null || f.ml > best.ml ? f : best), null);
  if (lead === null) return null;
  if (found.some((f) => Math.abs(f.density / lead.density - 1) > DENSITY_AGREEMENT)) return null;
  if (lead.density < DENSITY_RANGE[0] || lead.density > DENSITY_RANGE[1]) return null;
  return round3(lead.density);
}

/** The same record with its values per 100 ml instead of per 100 g: each value times the density of that record (g/ml), rounded as the database prints. */
export function candidateInMl(candidate: ReferenceCandidate, density: number): ReferenceCandidate {
  const scale = <K extends string>(values: Readonly<Partial<Record<K, number>>>): Partial<Record<K, number>> =>
    Object.fromEntries(Object.entries<number | undefined>(values).flatMap(([key, value]) => (value === undefined ? [] : [[key, round3(value * density)]]))) as Partial<Record<K, number>>;
  return { ...candidate, per100: scale(candidate.per100), micros: scale(candidate.micros) };
}

// ---------------------------------------------------------------- the real client

export interface FdcDeps {
  readonly fetch: typeof fetch;
  /** The device secrets (`store.secrets()`). */
  readonly readSecrets: () => Promise<Readonly<Record<string, string>>>;
  readonly timeoutMs?: number;
  /** Whether the device says it is connected (default: `navigator.onLine`). */
  readonly isOnline?: () => boolean;
  /** Where searches are kept per query (SNW-723); without it every search goes to the service. */
  readonly searchCache?: SearchCache;
  readonly now?: () => number;
}

async function keyOf(deps: FdcDeps): Promise<{ readonly key: string; readonly demo: boolean }> {
  const secrets = await deps.readSecrets();
  const typed = secrets[FDC_SECRET];
  return typeof typed === "string" && typed.trim() !== "" ? { key: typed.trim(), demo: false } : { key: FDC_DEMO_KEY, demo: true };
}

export function createFdcClient(deps: FdcDeps): ReferenceClient {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const now = deps.now ?? Date.now;
  const isOnline = deps.isOnline ?? ((): boolean => typeof navigator === "undefined" || navigator.onLine !== false);
  /** One GET to FoodData Central: the key goes in the address, every failure becomes one readable kind, the answer is parsed JSON. */
  const get = async (address: (key: string) => string, outer: AbortSignal | undefined): Promise<Result<unknown, ReferenceError>> => {
      const { key, demo } = await keyOf(deps);
      const fail = (kind: ReferenceErrorKind): Result<never, ReferenceError> => err({ kind, demoKey: demo });
      const stopped = (): boolean => outer?.aborted === true;
      if (stopped()) return fail("aborted");
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const stop = (): void => controller.abort();
      outer?.addEventListener("abort", stop, { once: true });
      // The documented form of the request: the key is a parameter of the address (it goes to this one host over TLS and is never
      // logged). The address is therefore a secret: `no-store` keeps it out of the browser's cache on disk.
      const url = address(key);
      let response: Response;
      let text: string | null;
      try {
        response = await deps.fetch(url, { method: "GET", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal });
        text = await readTextUpTo(response, MAX_ANSWER_BYTES);
      } catch (cause) {
        if (stopped()) return fail("aborted");
        if (timedOut) return fail("timeout");
        // The request did not arrive. Only the device's own word makes it «offline»; otherwise something between the page and USDA stopped it.
        if (!isOnline()) return fail("offline");
        return err({ kind: "network", demoKey: demo, detail: cause instanceof Error && cause.name !== "" ? cause.name : "Error" });
      } finally {
        clearTimeout(timer);
        outer?.removeEventListener("abort", stop);
      }
      if (response.status === 429) return fail("rate-limited");
      if (response.status === 401 || response.status === 403) return fail("auth");
      if (response.status >= 500) return fail("server");
      if (response.status < 200 || response.status >= 300) return fail("invalid");
      // Reading what came back is never a network matter: a bad answer is «invalid».
      if (text === null) return fail("invalid");
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        return fail("invalid");
      }
      return ok(body);
  };
  return {
    async usesDemoKey() {
      return (await keyOf(deps)).demo;
    },
    async search(query, outer) {
      const kept = await deps.searchCache?.read(query).catch(() => null);
      const fresh = kept != null && now() - kept.at < SEARCH_CACHE_DAYS * 24 * 60 * 60 * 1000;
      if (kept != null && fresh) return ok(candidatesFromSearch(kept.body));
      const answer = await get((key) => `${FDC_HOST}/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(query)}&dataType=Foundation,SR%20Legacy&pageSize=${SEARCH_PAGE_SIZE}`, outer);
      if (answer.ok) {
        await deps.searchCache?.write(query, answer.value).catch(() => undefined);
        return ok(candidatesFromSearch(answer.value));
      }
      // The request did not arrive (offline, blocked): an older copy of this very search is better than nothing. A refusal of the service is not hidden.
      if (kept != null && (answer.error.kind === "offline" || answer.error.kind === "network" || answer.error.kind === "timeout")) return ok(candidatesFromSearch(kept.body));
      return answer;
    },
    async density(id, outer) {
      if (!RECORD_ID.test(id)) return err({ kind: "invalid", demoKey: (await keyOf(deps)).demo });
      const answer = await get((key) => `${FDC_HOST}/fdc/v1/food/${id}?api_key=${encodeURIComponent(key)}`, outer);
      return answer.ok ? ok(densityFromPortions(answer.value)) : answer;
    },
    async carbs(ids, outer) {
      const wanted = [...new Set(ids)].filter((id) => RECORD_ID.test(id));
      const found = new Map<string, CarbsOfRecord>();
      // One request for twenty records: thirty requests an hour are all the shared key has.
      for (let i = 0; i < wanted.length; i += RECORDS_PER_REQUEST) {
        const group = wanted.slice(i, i + RECORDS_PER_REQUEST).join(",");
        const answer = await get((key) => `${FDC_HOST}/fdc/v1/foods?api_key=${encodeURIComponent(key)}&fdcIds=${group}&nutrients=205,291&format=abridged`, outer);
        if (!answer.ok) return answer;
        if (!Array.isArray(answer.value)) return err({ kind: "invalid", demoKey: (await keyOf(deps)).demo });
        for (const [id, record] of carbsFromRecords(answer.value)) found.set(id, record);
      }
      return ok(found);
    },
  };
}

export type ReferenceErrorText = `ref.error.${ReferenceErrorKind}` | "ref.error.rate-limited.demo" | "ref.error.auth.demo";

/** The short technical name to show small beside a request that did not arrive, so it can be copied; `null` when there is none. */
export const referenceErrorDetail = (error: ReferenceError): string | null => error.detail ?? null;

/** The readable line for a failure, as a catalog key. */
export function referenceErrorKey(error: ReferenceError): ReferenceErrorText {
  if (error.demoKey && error.kind === "rate-limited") return "ref.error.rate-limited.demo";
  if (error.demoKey && error.kind === "auth") return "ref.error.auth.demo";
  return `ref.error.${error.kind}`;
}
