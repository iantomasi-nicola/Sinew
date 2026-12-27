import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { importOffProduct, type OffProduct, type Result } from "@sinew/domain";
import {
  cacheLookup,
  cachePut,
  cacheRecordId,
  looseNumber,
  OFF_CACHE_COLLECTION,
  OFF_COLLECTION_SCHEMAS,
  OFF_TTL_MS,
  offCacheFromData,
  offCacheToData,
  offHttpError,
  offNetworkError,
  offProductKey,
  offSearchKey,
  oneLine,
  isTransientOffError,
  parseOffJson,
  parseOffProduct,
  parseOffSearch,
  readOffProductResponse,
  readOffSearchResponse,
  type OffCacheEntry,
} from "./off-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { validateRecord } from "./record";
import { ALL_COLLECTION_NAMES } from "./test-support/collections";
import { stamp } from "./test-support/fixtures";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${JSON.stringify(r.error)}`);
  return r.value;
}
const errorOf = <T, E>(r: Result<T, E>): E => {
  if (r.ok) throw new Error("expected an error");
  return r.error;
};

// Synthetic payloads in the shape OFF uses; nothing here comes from the real database.
const PASTA = {
  code: "8000000000019",
  status: 1,
  product: {
    code: "8000000000019",
    product_name: "Pasta test",
    product_name_it: "Pasta di prova",
    product_name_en: "Test pasta",
    brands: "Acme, Acme Bio",
    quantity: "500 g",
    product_quantity: "500",
    product_quantity_unit: "g",
    serving_quantity: 80,
    nutriments: { "energy-kcal_100g": 350, "energy_100g": 1464, proteins_100g: "12.5", carbohydrates_100g: "70,5", fat_100g: 2, fiber_100g: 0, sodium_100g: "0.004", unknown_field: "x" },
    some_future_field: { a: 1 },
  },
};

describe("looseNumber", () => {
  it.each([
    [12, 12], ["12.5", 12.5], [" 12,5 ", 12.5], ["1e2", 100], ["-3", -3], [".5", 0.5], [0, 0], ["0", 0],
  ])("reads %j as %j", (input, expected) => expect(looseNumber(input)).toBe(expected));

  it.each([[""], ["  "], ["abc"], ["12 g"], [Number.NaN], [Number.POSITIVE_INFINITY], [null], [undefined], [true], [[1]], [{}], ["1.2.3"], ["Infinity"], ["1e999"]])("reads %j as not stated", (input) => expect(looseNumber(input)).toBeNull());
});

describe("parseOffProduct", () => {
  it("reads a product: numeric strings, comma decimals, the first brand, the pack and the serving; ignores unknown fields", () => {
    const p = value(parseOffProduct(PASTA));
    expect(p).toEqual({
      code: "8000000000019", name: "Pasta di prova", brand: "Acme", basis: "g", servingAmount: 80, packAmount: 500,
      nutrients: { energyKcal: 350, energyKj: 1464, protein: 12.5, carbs: 70.5, fat: 2, fibre: 0, sugars: null, saturated: null, salt: null, sodium: 0.004 },
    });
  });

  it("chooses the name by language, then falls back", () => {
    expect(value(parseOffProduct(PASTA, { language: "en" })).name).toBe("Test pasta");
    const only = { status: 1, product: { code: "8000000000019", product_name: "Solo base" } };
    expect(value(parseOffProduct(only, { language: "en" })).name).toBe("Solo base");
    expect(value(parseOffProduct({ status: 1, product: { code: "8000000000019" } })).name).toBeNull();
  });

  it("uses the top-level code when the product has none, and refuses a product with no code at all", () => {
    expect(value(parseOffProduct({ status: 1, code: 8000000000019, product: { product_name: "A" } })).code).toBe("8000000000019");
    expect(errorOf(parseOffProduct({ status: 1, product: { product_name: "A" } })).kind).toBe("invalid-payload");
  });

  it("a drink is per 100 ml; units and multipacks are converted into the basis unit", () => {
    const drink = (extra: Record<string, unknown>) => value(parseOffProduct({ status: 1, product: { code: "1", product_name: "D", ...extra } }));
    expect(drink({ quantity: "33 cl" })).toMatchObject({ basis: "ml", packAmount: 330 });
    expect(drink({ quantity: "6 x 33 cl" })).toMatchObject({ basis: "ml", packAmount: 1980 });
    expect(drink({ product_quantity: 1, product_quantity_unit: "l" })).toMatchObject({ basis: "ml", packAmount: 1000 });
    expect(drink({ product_quantity: "0.5", product_quantity_unit: "kg" })).toMatchObject({ basis: "g", packAmount: 500 });
    expect(drink({ quantity: "about a litre" })).toMatchObject({ basis: "g", packAmount: null });
    expect(drink({ product_quantity: 5e9, product_quantity_unit: "g" }).packAmount).toBeNull();
    expect(drink({ product_quantity: -5 }).packAmount).toBeNull();
  });

  it("status 0 is not-found; a missing product with status 1 is an unexpected answer", () => {
    expect(errorOf(parseOffProduct({ status: 0, status_verbose: "product not found", code: "1" })).kind).toBe("not-found");
    expect(errorOf(parseOffProduct({ status: "0" })).kind).toBe("not-found");
    expect(errorOf(parseOffProduct({ status: 1 })).kind).toBe("invalid-payload");
    expect(errorOf(parseOffProduct({ status_verbose: "product not found" })).kind).toBe("not-found");
  });

  it.each([[null], [undefined], [42], ["text"], [[]], [{ status: 1, product: "x" }], [{ status: 1, product: [] }]])("an answer of %j is an unexpected answer with a one-line message", (raw) => {
    const e = errorOf(parseOffProduct(raw));
    expect(e.kind).toBe("invalid-payload");
    expect(e.message).not.toMatch(/\n/);
  });

  it("a nutriments field of the wrong type leaves every nutrient unknown instead of failing", () => {
    for (const nutriments of ["none", [], 7, null]) {
      const p = value(parseOffProduct({ status: 1, product: { code: "1", product_name: "X", nutriments } }));
      expect(Object.values(p.nutrients).every((v) => v === null)).toBe(true);
    }
  });

  it("feeds the domain: the parsed product becomes a food, salt from sodium", () => {
    const imported = value(importOffProduct(value(parseOffProduct(PASTA)), "id-1"));
    expect(imported.food.name).toBe("Pasta di prova");
    expect(imported.food.per100.salt).toBe(0.01);
    expect(imported.food.per100.sugars).toBeNull();
    expect(imported.derived).toEqual(["salt-from-sodium"]);
  });

  // The shape of a US product as read from the public API on 25/12/2026, with an invented name and rounded values.
  const US = { status: 1, product: { code: "8000000000019", product_name: "US test cereal", countries_tags: ["en:united-states"], nutriments: { "energy-kcal_100g": 368, proteins_100g: 13, "carbohydrates-total_100g": 73, fat_100g: 6, fiber_100g: 10 } } };

  it("a US label with only the total carbohydrates: read as a total, and the food gets them without fibre", () => {
    const product = value(parseOffProduct(US));
    expect(product.nutrients.carbs).toBeNull();
    expect(product.nutrients.carbsTotal).toBe(73);
    expect(product.countries).toEqual(["en:united-states"]);
    const imported = value(importOffProduct(product, "id-1"));
    expect(imported.food.per100.carbs).toBe(63);
    expect(imported.derived).toEqual(["carbs-net-of-fibre"]);
  });

  it("a product without the total or the countries does not carry them, and countries that are not a list of texts are not stated", () => {
    const plain = value(parseOffProduct(PASTA));
    expect("carbsTotal" in plain.nutrients || "countries" in plain).toBe(false);
    for (const countries_tags of ["en:italy", 3, null, [], [1], [{ a: 1 }]]) expect(value(parseOffProduct({ ...US, product: { ...US.product, countries_tags } })).countries).toBeUndefined();
  });

  it("reads the NOVA group and the additives as Open Food Facts states them, and ignores what is not that (SNW-498)", () => {
    const withQuality = { ...US, product: { ...US.product, nova_group: 4, additives_tags: ["en:e330", "en:e415"] } };
    const product = value(parseOffProduct(withQuality));
    expect(product.novaGroup).toBe(4);
    expect(product.additives).toEqual(["en:e330", "en:e415"]);
    const plain = value(parseOffProduct(US));
    expect("novaGroup" in plain || "additives" in plain).toBe(false);
    for (const nova_group of [0, 5, 2.5, "3", null, "unknown"]) expect(value(parseOffProduct({ ...US, product: { ...US.product, nova_group } })).novaGroup).toBeUndefined();
    for (const additives_tags of [[], "en:e330", [1], null]) expect(value(parseOffProduct({ ...US, product: { ...US.product, additives_tags } })).additives).toBeUndefined();
  });

  it("keeps hostile text as text and does not pollute prototypes", () => {
    const text = '{"status":1,"product":{"code":"1","product_name":"<img src=x onerror=alert(1)>","__proto__":{"polluted":true},"nutriments":{"__proto__":{"x":1}}}}';
    const p = value(parseOffProduct(value(parseOffJson(text))));
    expect(p.name).toBe("<img src=x onerror=alert(1)>");
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });
});

describe("parseOffSearch", () => {
  const hit = (code: string, name: string | null) => ({ code, product_name: name, nutriments: { "energy-kcal_100g": "300" } });

  it("reads classic `products` and search-a-licious `hits`, skipping entries that cannot be used", () => {
    const list = [hit("1", "Uno"), hit("2", null), { product_name: "No code" }, "junk", null, hit("3", "Tre")];
    for (const key of ["products", "hits"]) {
      const r = value(parseOffSearch({ [key]: list, count: 6 }));
      expect(r.products.map((p) => p.code)).toEqual(["1", "3"]);
      expect(r.skipped).toBe(4);
      expect(r.products[0]?.nutrients.energyKcal).toBe(300);
    }
  });

  it("an empty list is an answer", () => {
    expect(value(parseOffSearch({ products: [] }))).toEqual({ products: [], skipped: 0 });
  });

  it("no list is an unexpected answer", () => {
    expect(errorOf(parseOffSearch({ count: 0 })).kind).toBe("invalid-payload");
    expect(errorOf(parseOffSearch({ products: "x" })).kind).toBe("invalid-payload");
    expect(errorOf(parseOffSearch(null)).kind).toBe("invalid-payload");
  });

  it("returns at most 100 products and counts the rest as skipped", () => {
    const r = value(parseOffSearch({ products: Array.from({ length: 150 }, (_, i) => hit(String(i + 1), `P${i}`)) }));
    expect(r.products).toHaveLength(100);
    expect(r.skipped).toBe(50);
  });
});

describe("errors", () => {
  it("classifies HTTP statuses", () => {
    expect(offHttpError(404).kind).toBe("not-found");
    expect(offHttpError(429, "30")).toMatchObject({ kind: "rate-limited", retryAfterSeconds: 30 });
    expect(offHttpError(429, "Wed, 21 Oct 2026 07:28:00 GMT")).toMatchObject({ kind: "rate-limited", retryAfterSeconds: null });
    expect(offHttpError(429)).toMatchObject({ retryAfterSeconds: null });
    expect(offHttpError(429, "999999999")).toMatchObject({ retryAfterSeconds: 86_400 });
    expect(offHttpError(503)).toMatchObject({ kind: "server", status: 503 });
    expect(offHttpError(403)).toMatchObject({ kind: "http", status: 403 });
  });

  it("only network, rate limit and server errors are worth retrying later", () => {
    expect([offNetworkError(), offHttpError(429), offHttpError(500), offHttpError(404), offHttpError(400)].map(isTransientOffError)).toEqual([true, true, true, false, false]);
  });

  it("every message is one line", () => {
    expect(offNetworkError("line one\nline two").message).not.toMatch(/\n/);
    expect(oneLine("a\r\n  b\t\tc")).toBe("a b c");
    expect(oneLine("x".repeat(500))).toHaveLength(200);
  });

  it("invalid JSON is a value", () => {
    expect(errorOf(parseOffJson("<html>502</html>")).kind).toBe("invalid-json");
    expect(errorOf(parseOffJson("")).kind).toBe("invalid-json");
  });

  it("reads whole responses: success, 404 with a JSON body, 429, 500, a non-JSON success", () => {
    expect(value(readOffProductResponse({ status: 200, text: JSON.stringify(PASTA) })).code).toBe("8000000000019");
    expect(errorOf(readOffProductResponse({ status: 404, text: '{"status":0}' })).kind).toBe("not-found");
    expect(errorOf(readOffProductResponse({ status: 200, text: '{"status":0}' })).kind).toBe("not-found");
    expect(errorOf(readOffProductResponse({ status: 429, text: "", retryAfter: "12" }))).toMatchObject({ kind: "rate-limited", retryAfterSeconds: 12 });
    expect(errorOf(readOffProductResponse({ status: 500, text: "boom" })).kind).toBe("server");
    expect(errorOf(readOffProductResponse({ status: 200, text: "not json" })).kind).toBe("invalid-json");
    expect(value(readOffSearchResponse({ status: 200, text: '{"hits":[]}' })).products).toEqual([]);
    expect(errorOf(readOffSearchResponse({ status: 429, text: "" })).kind).toBe("rate-limited");
    expect(errorOf(readOffSearchResponse({ status: 200, text: "[1]" })).kind).toBe("invalid-payload");
  });
});

describe("hostile payloads (property)", () => {
  const RUNS = { numRuns: 400 };
  const oneLineMsg = (m: string) => !/[\n\r]/.test(m) && m.length <= 200;
  const check = (r: Result<unknown, { message: string }>) => { if (!r.ok) expect(oneLineMsg(r.error.message)).toBe(true); };
  const finiteOrNull = (v: number | null | undefined) => v === null || Number.isFinite(v);

  it("any JSON never throws and always gives a value or a one-line error", () => {
    fc.assert(fc.property(fc.jsonValue(), (raw) => {
      check(parseOffProduct(raw));
      check(parseOffSearch(raw));
    }), RUNS);
  });

  it("any arbitrary value (undefined, NaN, bigint, nested) never throws", () => {
    fc.assert(fc.property(fc.anything({ withBigInt: true, withNullPrototype: true, withBoxedValues: true, withTypedArray: true }), (raw) => {
      check(parseOffProduct(raw));
      check(parseOffSearch(raw));
    }), RUNS);
  });

  it("a product with any junk in its fields gives finite numbers or null, bounded texts and a bounded pack", () => {
    const junk = fc.oneof(fc.string(), fc.double(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }), fc.dictionary(fc.string({ maxLength: 4 }), fc.string({ maxLength: 4 }), { maxKeys: 2 }));
    const keys = ["code", "product_name", "product_name_it", "product_name_en", "brands", "serving_quantity", "product_quantity", "product_quantity_unit", "quantity"] as const;
    const nutriKeys = ["energy-kcal_100g", "energy_100g", "energy-kj_100g", "proteins_100g", "carbohydrates_100g", "carbohydrates-total_100g", "fat_100g", "fiber_100g", "sugars_100g", "saturated-fat_100g", "salt_100g", "sodium_100g"] as const;
    fc.assert(fc.property(
      fc.record(Object.fromEntries(keys.map((k) => [k, junk])) as Record<(typeof keys)[number], fc.Arbitrary<unknown>>, { requiredKeys: [] }),
      fc.record(Object.fromEntries(nutriKeys.map((k) => [k, junk])) as Record<(typeof nutriKeys)[number], fc.Arbitrary<unknown>>, { requiredKeys: [] }),
      fc.constantFrom("it" as const, "en" as const),
      (product, nutriments, language) => {
        const r = parseOffProduct({ status: 1, code: "1", product: { ...product, nutriments } }, { language });
        check(r);
        if (r.ok) {
          const p = r.value;
          expect(Object.values(p.nutrients).every(finiteOrNull)).toBe(true);
          expect(finiteOrNull(p.servingAmount) && finiteOrNull(p.packAmount)).toBe(true);
          expect(p.packAmount === null || (p.packAmount > 0 && p.packAmount <= 100_000)).toBe(true);
          expect(p.code.length <= 32 && (p.name ?? "").length <= 200 && (p.brand ?? "").length <= 200).toBe(true);
          // and the domain never throws on it either
          importOffProduct(p, "x");
        }
      },
    ), RUNS);
  });

  it("any text through the response readers never throws", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 700 }), fc.string(), fc.option(fc.string(), { nil: null }), (status, text, retryAfter) => {
      check(readOffProductResponse({ status, text, retryAfter }));
      check(readOffSearchResponse({ status, text, retryAfter }));
    }), RUNS);
  });
});

describe("cache keys", () => {
  it("one key per product whatever the spelling of the barcode, none for an invalid one", () => {
    expect(value(offProductKey("036000291452"))).toBe("product:0036000291452");
    expect(value(offProductKey("0036000291452"))).toBe("product:0036000291452");
    expect(errorOf(offProductKey("123"))).toBe("bad-length");
  });

  it("one key per search: case, accents, punctuation and spaces do not matter; word order does; empty is none", () => {
    expect(offSearchKey("  Caffè   D'Orzo! ")).toBe("search:caffe d orzo");
    expect(offSearchKey("CAFFE d orzo")).toBe(offSearchKey("caffè d'orzo"));
    expect(offSearchKey("orzo caffe")).not.toBe(offSearchKey("caffe orzo"));
    expect(offSearchKey(" ?! ")).toBeNull();
    expect(offSearchKey("")).toBeNull();
    expect((offSearchKey("a".repeat(1000)) ?? "").length).toBeLessThanOrEqual(7 + 120);
  });
});

describe("cacheLookup and cachePut", () => {
  const product: OffProduct = value(parseOffProduct(PASTA));
  const entry = (key: string, fetchedAt: number): OffCacheEntry => ({ key, fetchedAt, value: { kind: "product", product } });
  const TTL = OFF_TTL_MS.search;

  it("fresh inside the time to live, stale at and after it, miss for an unknown key", () => {
    const list = [entry("product:1", 1_000)];
    expect(cacheLookup(list, "product:1", 1_000 + TTL - 1, TTL).state).toBe("fresh");
    expect(cacheLookup(list, "product:1", 1_000 + TTL, TTL).state).toBe("stale");
    expect(cacheLookup(list, "product:2", 1_000, TTL).state).toBe("miss");
    expect(cacheLookup([], "product:1", 1_000, TTL).state).toBe("miss");
  });

  it("an entry from the future (the clock went back) is stale, never fresh; a zero ttl is always stale", () => {
    expect(cacheLookup([entry("k", 5_000)], "k", 1_000, TTL).state).toBe("stale");
    expect(cacheLookup([entry("k", 1_000)], "k", 1_000, 0).state).toBe("stale");
  });

  it("with duplicates of a key the newest wins", () => {
    const r = cacheLookup([entry("k", 1_000), entry("k", 3_000), entry("k", 2_000)], "k", 3_500, TTL);
    expect(r.state === "fresh" && r.entry.fetchedAt).toBe(3_000);
  });

  it("put replaces the same key, keeps the others and does not touch the input", () => {
    const before: readonly OffCacheEntry[] = [entry("a", 1), entry("b", 2)];
    const snapshot = JSON.stringify(before);
    const after = cachePut(before, entry("a", 9));
    expect(after.entries.map((e) => [e.key, e.fetchedAt])).toEqual([["b", 2], ["a", 9]]);
    expect(after.evicted).toEqual([]);
    expect(JSON.stringify(before)).toBe(snapshot);
  });

  it("put drops the oldest beyond the limit and says which, even for a limit below 1", () => {
    const full = Array.from({ length: 5 }, (_, i) => entry(`k${i}`, i + 1));
    const r = cachePut(full, entry("new", 100), 3);
    expect(r.entries.map((e) => e.key)).toEqual(["k3", "k4", "new"]);
    expect(r.evicted).toEqual(["k0", "k1", "k2"]);
    expect(cachePut(full, entry("only", 1), 0).entries.map((e) => e.key)).toEqual(["only"]);
  });

  it("put never evicts the entry just written, even if its time is the oldest", () => {
    const r = cachePut([entry("x", 50), entry("y", 60)], entry("old", 1), 2);
    expect(r.entries.map((e) => e.key)).toContain("old");
    expect(r.entries).toHaveLength(2);
  });

  it("property: size is bounded, keys are unique, the new entry is found", () => {
    fc.assert(fc.property(
      fc.array(fc.tuple(fc.constantFrom("a", "b", "c", "d", "e", "f"), fc.integer({ min: 0, max: 1000 })), { maxLength: 30 }),
      fc.integer({ min: 1, max: 4 }),
      (puts, max) => {
        let entries: readonly OffCacheEntry[] = [];
        for (const [key, at] of puts) {
          const r = cachePut(entries, entry(key, at), max);
          entries = r.entries;
          expect(entries.length).toBeLessThanOrEqual(max);
          expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
          expect(cacheLookup(entries, key, at, 10).state).toBe("fresh");
        }
      },
    ), { numRuns: 200 });
  });
});

describe("cache records", () => {
  const product = value(parseOffProduct(PASTA));
  const values: OffCacheEntry[] = [
    { key: "product:8000000000019", fetchedAt: 1_700_000_000_000, value: { kind: "product", product } },
    { key: "product:8000000000026", fetchedAt: 5, value: { kind: "not-found" } },
    { key: "search:pasta", fetchedAt: 6, value: { kind: "search", products: [product, { ...product, code: "2", name: null }] } },
    { key: "product:8000000000033", fetchedAt: 7, value: { kind: "product", product: { ...product, nutrients: { ...product.nutrients, carbsTotal: 73 }, countries: ["en:united-states"], novaGroup: 3, additives: ["en:e330"] } } },
  ];

  it("round-trips every kind of entry through its JSON", () => {
    for (const e of values) {
      expect(value(offCacheFromData(JSON.parse(JSON.stringify(offCacheToData(e))) as unknown))).toEqual(e);
    }
  });

  it("the record id is a valid lower-case UUID, the same for the same key and different for different keys", () => {
    const a = cacheRecordId("product:8000000000019");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(cacheRecordId("product:8000000000019")).toBe(a);
    expect(cacheRecordId("product:8000000000026")).not.toBe(a);
    expect(cacheRecordId("")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("property: ids are valid records ids and rarely collide", () => {
    fc.assert(fc.property(fc.string({ maxLength: 80 }), (key) => {
      const row = { collection: OFF_CACHE_COLLECTION, id: cacheRecordId(key), data: offCacheToData({ key: key === "" ? "k" : key, fetchedAt: 1, value: { kind: "not-found" } }), hlc: stamp(1_700_000_000_000), deleted: false };
      expect(validateRecord(row, OFF_COLLECTION_SCHEMAS).ok).toBe(true);
    }), { numRuns: 300 });
    const ids = new Set(Array.from({ length: 5_000 }, (_, i) => cacheRecordId(`product:${i}`)));
    expect(ids.size).toBe(5_000);
  });

  it("the schema accepts an entry with an extra field and refuses a bad one with a reason", () => {
    const row = (data: unknown) => ({ collection: OFF_CACHE_COLLECTION, id: cacheRecordId("k"), data, hlc: stamp(1_700_000_000_000), deleted: false });
    const good = offCacheToData(values[0] as OffCacheEntry) as Record<string, unknown>;
    expect(validateRecord(row({ ...good, future: 1 }), OFF_COLLECTION_SCHEMAS).ok).toBe(true);
    const bad = validateRecord(row({ ...good, fetchedAt: -1 }), OFF_COLLECTION_SCHEMAS);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.startsWith("data:")).toBe(true);
    expect(validateRecord(row({ key: "k", fetchedAt: 1, value: { kind: "search", products: [{}] } }), OFF_COLLECTION_SCHEMAS).ok).toBe(false);
  });

  it("is a separate map: the existing domain collections are unchanged", () => {
    expect(Object.keys(OFF_COLLECTION_SCHEMAS)).toEqual(["off_cache"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).not.toContain("off_cache");
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toHaveLength(ALL_COLLECTION_NAMES.length);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toHaveLength(ALL_COLLECTION_NAMES.length);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)).toHaveLength(ALL_COLLECTION_NAMES.length);
  });
});

describe("Nutri-Score and picture in the Open Food Facts answer", () => {
  const IMG = "https://images.openfoodfacts.org/images/products/800/000/000/0019";
  const answer = (extra: Record<string, unknown>) => ({ status: 1, product: { code: "8000000000019", product_name: "Pasta test", nutriments: { "energy-kcal_100g": 350, proteins_100g: 12, carbohydrates_100g: 70, fat_100g: 2 }, ...extra } });
  const read = (extra: Record<string, unknown>) => value(parseOffProduct(answer(extra)));

  it.each([["a", "a"], ["B", "b"], [" c ", "c"], ["unknown", "unknown"], ["not-applicable", "not-applicable"], ["zzz", "zzz"]])("nutriscore_grade %j is carried as %j", (raw, grade) => {
    expect(read({ nutriscore_grade: raw }).nutriScoreGrade).toBe(grade);
  });

  it.each([[undefined], [null], [""], ["   "], [5], [{ a: 1 }], [["a"]]])("nutriscore_grade %j is not there", (raw) => {
    const p = read({ nutriscore_grade: raw });
    expect(p.nutriScoreGrade).toBeUndefined();
    expect("nutriScoreGrade" in p).toBe(false);
  });

  it("a very long grade is cut, it can never become a letter", () => {
    const p = read({ nutriscore_grade: `a${"x".repeat(500)}` });
    expect(p.nutriScoreGrade).toHaveLength(32);
    expect(value(importOffProduct(p, "f1")).food.nutriScore).toBeNull();
  });

  it("carries the three picture addresses as sent, and nothing when there are none", () => {
    expect(read({ image_front_small_url: `${IMG}/front_it.4.200.jpg`, image_front_url: `${IMG}/front_it.4.400.jpg`, image_url: `${IMG}/1.400.jpg` }).images).toEqual({
      frontSmall: `${IMG}/front_it.4.200.jpg`, front: `${IMG}/front_it.4.400.jpg`, image: `${IMG}/1.400.jpg`,
    });
    expect(read({ image_url: `${IMG}/1.400.jpg` }).images).toEqual({ frontSmall: null, front: null, image: `${IMG}/1.400.jpg` });
    expect("images" in read({})).toBe(false);
    expect("images" in read({ image_front_url: 7, image_url: "" })).toBe(false);
  });

  it("an address that is not Open Food Facts survives the parser but never the import", () => {
    const p = read({ nutriscore_grade: "b", image_front_small_url: "javascript:alert(1)", image_front_url: "http://images.openfoodfacts.org/a.jpg" });
    const imported = value(importOffProduct(p, "f1"));
    expect(imported.food.photo).toBeNull();
    expect(imported.ignored).toEqual(["photo"]);
    expect(imported.food.nutriScore?.grade).toBe("b");
  });

  it("end to end: the answer becomes a food with the letter, its fingerprint and the small picture", () => {
    const p = read({ nutriscore_grade: "C", image_front_small_url: `${IMG}/front_it.4.200.jpg`, image_front_url: `${IMG}/front_it.4.400.jpg` });
    const { food, ignored } = value(importOffProduct(p, "f1"));
    expect(ignored).toEqual([]);
    expect(food.nutriScore).toEqual({ grade: "c", source: "open-food-facts", readFrom: { basis: "g", per100: food.per100 } });
    expect(food.photo).toMatchObject({ source: "open-food-facts", url: `${IMG}/front_it.4.200.jpg`, largeUrl: `${IMG}/front_it.4.400.jpg` });
  });

  it("search answers carry them too, and a bad entry does not hide the others", () => {
    const list = value(parseOffSearch({ products: [{ code: "1", product_name: "A", nutriscore_grade: "e", image_front_small_url: `${IMG}/a.jpg` }, { code: "2", product_name: "B" }, 7] }));
    expect(list.products[0]).toMatchObject({ nutriScoreGrade: "e", images: { frontSmall: `${IMG}/a.jpg` } });
    expect(list.products[1]?.nutriScoreGrade).toBeUndefined();
    expect(list.skipped).toBe(1);
  });

  it("property: hostile values for the two fields never throw and never make an invalid food", () => {
    fc.assert(fc.property(fc.anything(), fc.anything(), fc.anything(), fc.anything(), (grade, small, front, image) => {
      const parsed = parseOffProduct(answer({ nutriscore_grade: grade, image_front_small_url: small, image_front_url: front, image_url: image }));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const imported = importOffProduct(parsed.value, "f1");
      expect(imported.ok).toBe(true);
      if (!imported.ok) return;
      const photo = imported.value.food.photo;
      if (photo !== null && photo.source === "open-food-facts") expect(photo.url.startsWith("https://")).toBe(true);
    }), { numRuns: 300 });
  });

  it("the cache keeps the letter and the picture addresses, and an entry from before them is still valid", () => {
    const withBoth = read({ nutriscore_grade: "b", image_front_small_url: `${IMG}/a.jpg` });
    const entry: OffCacheEntry = { key: "product:8000000000019", fetchedAt: 10, value: { kind: "product", product: withBoth } };
    expect(value(offCacheFromData(JSON.parse(JSON.stringify(offCacheToData(entry))) as unknown))).toEqual(entry);
    const before = offCacheToData({ key: "product:8000000000019", fetchedAt: 10, value: { kind: "product", product: read({}) } });
    const parsed = value(offCacheFromData(before));
    expect(parsed.value.kind === "product" && parsed.value.product.nutriScoreGrade).toBeFalsy();
    const row = (data: unknown) => ({ collection: OFF_CACHE_COLLECTION, id: cacheRecordId("k"), data, hlc: stamp(1_700_000_000_000), deleted: false });
    expect(validateRecord(row(before), OFF_COLLECTION_SCHEMAS).ok).toBe(true);
    const bad = offCacheToData(entry) as { value: { product: Record<string, unknown> } };
    bad.value.product["nutriScoreGrade"] = 5;
    expect(validateRecord(row(bad), OFF_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});
