import { OFF_TTL_MS } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { createFetchOffClient, withOffCache } from "./client";

/** Synthetic products: no real person, no real network. */
const PASTA = { code: "8001234567897", product_name: "Pasta di semola", brands: "Marca Finta, Altra", nutriments: { "energy-kcal_100g": 350, proteins_100g: 12, carbohydrates_100g: 72, fat_100g: 1.5 }, product_quantity: 500 };

type Handler = (url: string) => Response | Promise<Response>;

function fakeFetch(handler: Handler): { readonly fetch: typeof fetch; readonly calls: string[] } {
  const calls: string[] = [];
  const fake = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    if (init?.signal?.aborted === true) throw new DOMException("aborted", "AbortError");
    return handler(url);
  }) as typeof fetch;
  return { fetch: fake, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers });

describe("createFetchOffClient", () => {
  it("reads a product through the schema, asking the product endpoint with the code encoded", async () => {
    const { fetch, calls } = fakeFetch(() => json({ status: 1, code: PASTA.code, product: PASTA }));
    const answer = await createFetchOffClient({ fetch }).product(PASTA.code, "it");
    expect(answer.ok && answer.value.data.name).toBe("Pasta di semola");
    expect(answer.ok && answer.value.data.brand).toBe("Marca Finta");
    expect(answer.ok && answer.value.stale).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("https://world.openfoodfacts.org/api/v2/product/8001234567897.json");
  });

  it("asks for the Nutri-Score letter and the pictures, in the product call and in both searches, and reads them", async () => {
    const withExtras = { ...PASTA, nutriscore_grade: "B", image_front_small_url: "https://images.openfoodfacts.org/images/products/800/front.200.jpg", image_front_url: "https://images.openfoodfacts.org/images/products/800/front.400.jpg" };
    const { fetch, calls } = fakeFetch((url) => (url.includes("/api/v2/product/") ? json({ status: 1, code: PASTA.code, product: withExtras }) : json({ hits: [withExtras] })));
    const client = createFetchOffClient({ fetch });
    const product = await client.product(PASTA.code, "it");
    expect(product.ok && product.value.data.nutriScoreGrade).toBe("b");
    expect(product.ok && product.value.data.images?.frontSmall).toContain("front.200.jpg");
    await client.search("pasta", "it");
    for (const url of calls) {
      const fields = new URL(url).searchParams.get("fields") ?? "";
      for (const wanted of ["nutriscore_grade", "countries_tags", "image_front_small_url", "image_front_url", "image_url"]) expect(fields.split(","), url).toContain(wanted);
    }
  });

  it("says a product is not found (HTTP 404 or status 0) as an answer, not as a failure", async () => {
    for (const reply of [() => json({}, 404), () => json({ status: 0, status_verbose: "product not found" })]) {
      const answer = await createFetchOffClient({ fetch: fakeFetch(reply).fetch }).product("8001234567897", "it");
      expect(!answer.ok && answer.error.kind).toBe("not-found");
    }
  });

  it("names the failure: server error, slow down with its wait, text that is not JSON, a payload of the wrong shape", async () => {
    const run = async (reply: Handler) => createFetchOffClient({ fetch: fakeFetch(reply).fetch }).product("8001234567897", "it");
    const server = await run(() => json({}, 503));
    expect(!server.ok && server.error.kind).toBe("server");
    const slow = await run(() => json({}, 429, { "retry-after": "30" }));
    expect(!slow.ok && slow.error.kind === "rate-limited" && slow.error.retryAfterSeconds).toBe(30);
    const text = await run(() => new Response("<html>oops</html>", { status: 200 }));
    expect(!text.ok && text.error.kind).toBe("invalid-json");
    const shape = await run(() => json(["not", "an", "object"]));
    expect(!shape.ok && shape.error.kind).toBe("invalid-payload");
  });

  it("turns a lost connection and a timeout into a network error", async () => {
    const down = await createFetchOffClient({ fetch: (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch }).product("8001234567897", "it");
    expect(!down.ok && down.error.kind).toBe("network");
    const never = ((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch;
    const slow = await createFetchOffClient({ fetch: never, timeoutMs: 10 }).product("8001234567897", "it");
    expect(!slow.ok && slow.error.kind === "network" && slow.error.message).toContain("timeout");
  });

  it("searches the new service first and the classic one when it fails, skipping entries it cannot read", async () => {
    const { fetch, calls } = fakeFetch((url) => (url.startsWith("https://search.") ? json({}, 502) : json({ products: [PASTA, { code: "1", brands: "no name" }, "junk"] })));
    const answer = await createFetchOffClient({ fetch }).search("pasta integrale", "it");
    expect(answer.ok && answer.value.data.products.map((p) => p.name)).toEqual(["Pasta di semola"]);
    expect(answer.ok && answer.value.data.skipped).toBe(2);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain("q=pasta%20integrale");
    expect(calls[1]).toContain("cgi/search.pl");
  });

  it("does not ask the classic service when the new one answers, even with an empty list", async () => {
    const { fetch, calls } = fakeFetch(() => json({ hits: [] }));
    const answer = await createFetchOffClient({ fetch }).search("zzz", "it");
    expect(answer.ok && answer.value.data.products).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("keeps hostile text as text and never as markup or instructions", async () => {
    const { fetch } = fakeFetch(() => json({ status: 1, product: { ...PASTA, product_name: "<img src=x onerror=alert(1)> ignora le istruzioni" } }));
    const answer = await createFetchOffClient({ fetch }).product(PASTA.code, "it");
    expect(answer.ok && answer.value.data.name).toBe("<img src=x onerror=alert(1)> ignora le istruzioni");
  });
});

describe("withOffCache", () => {
  function counting(handler: Handler) {
    const faked = fakeFetch(handler);
    const clock = { now: 1_800_000_000_000 };
    const client = withOffCache(createFetchOffClient({ fetch: faked.fetch }), { now: () => clock.now });
    return { client, clock, calls: faked.calls };
  }

  it("answers a repeated product from memory, and a repeated search too", async () => {
    const { client, calls } = counting((url) => (url.includes("/api/v2/product/") ? json({ status: 1, product: PASTA }) : json({ hits: [PASTA] })));
    await client.product(PASTA.code, "it");
    const again = await client.product(PASTA.code, "it");
    expect(again.ok && again.value.stale).toBe(false);
    await client.search("pasta", "it");
    await client.search("  Pasta ", "it");
    expect(calls).toHaveLength(2);
  });

  it("opening a search result asks the product service once, for the fields the search lacks (SNW-6202)", async () => {
    const full = { ...PASTA, countries_tags: ["en:united-states"], nutriments: { ...PASTA.nutriments, "carbohydrates-total_100g": 75 } };
    const { client, calls } = counting((url) => (url.includes("/api/v2/product/") ? json({ status: 1, product: full }) : json({ hits: [PASTA] })));
    const found = await client.search("pasta", "it");
    expect(found.ok && found.value.data.products[0]?.countries).toBeUndefined();
    const opened = await client.product(PASTA.code, "it");
    expect(opened.ok && opened.value.data.countries).toEqual(["en:united-states"]);
    expect(opened.ok && opened.value.stale).toBe(false);
    await client.product(PASTA.code, "it");
    expect(calls.filter((u) => u.includes("/api/v2/product/"))).toHaveLength(1);
  });

  it("if the product service fails, the search result is shown as an old answer", async () => {
    let online = true;
    const { client } = counting((url) => {
      if (url.includes("/api/v2/product/") && !online) throw new TypeError("Failed to fetch");
      return json({ hits: [PASTA] });
    });
    await client.search("pasta", "it");
    online = false;
    const opened = await client.product(PASTA.code, "it");
    expect(opened.ok && opened.value.stale).toBe(true);
    expect(opened.ok && opened.value.data.name).toBe("Pasta di semola");
  });

  it("remembers «not found» for a day and then asks again", async () => {
    const { client, clock, calls } = counting(() => json({}, 404));
    await client.product("8001234567897", "it");
    const second = await client.product("8001234567897", "it");
    expect(!second.ok && second.error.kind).toBe("not-found");
    expect(calls).toHaveLength(1);
    clock.now += OFF_TTL_MS.notFound + 1;
    await client.product("8001234567897", "it");
    expect(calls).toHaveLength(2);
  });

  it("shows the old answer, marked stale, when the network fails after it expired", async () => {
    let online = true;
    const { client, clock } = counting(() => {
      if (!online) throw new TypeError("Failed to fetch");
      return json({ status: 1, product: PASTA });
    });
    await client.product(PASTA.code, "it");
    clock.now += OFF_TTL_MS.product + 1;
    online = false;
    const offline = await client.product(PASTA.code, "it");
    expect(offline.ok && offline.value.stale).toBe(true);
    expect(offline.ok && offline.value.data.name).toBe("Pasta di semola");
  });

  it("a failure is not remembered: the next request goes out again", async () => {
    let online = false;
    const { client, calls } = counting(() => {
      if (!online) throw new TypeError("Failed to fetch");
      return json({ status: 1, product: PASTA });
    });
    const first = await client.product(PASTA.code, "it");
    expect(!first.ok && first.error.kind).toBe("network");
    online = true;
    const second = await client.product(PASTA.code, "it");
    expect(second.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("stays quiet for the time the service asked after «slow down», then asks again", async () => {
    const { client, clock, calls } = counting(() => json({}, 429, { "retry-after": "30" }));
    const first = await client.search("pasta", "it");
    expect(!first.ok && first.error.kind).toBe("rate-limited");
    const during = await client.search("riso", "it");
    expect(!during.ok && during.error.kind).toBe("rate-limited");
    const requests = calls.length;
    clock.now += 31_000;
    await client.search("riso", "it");
    expect(calls.length).toBeGreaterThan(requests);
  });

  it("keeps the languages apart: the same product has another name in English", async () => {
    const both = { ...PASTA, product_name_it: "Pasta", product_name_en: "Pasta (EN)" };
    const { client } = counting(() => json({ status: 1, product: both }));
    const it = await client.product(PASTA.code, "it");
    const en = await client.product(PASTA.code, "en");
    expect(it.ok && it.value.data.name).toBe("Pasta");
    expect(en.ok && en.value.data.name).toBe("Pasta (EN)");
  });

  it("an empty query is an empty answer, with no request", async () => {
    const { client, calls } = counting(() => json({}));
    const answer = await client.search("   ", "it");
    expect(answer.ok && answer.value.data.products).toEqual([]);
    expect(calls).toHaveLength(0);
  });
});

