import { describe, expect, it, vi } from "vitest";
import { createFetchAiClient } from "../features/ai/client";
import { AI_PROVIDER_INFO } from "../features/ai/services";
import { createFetchIcuClient } from "../features/icu/client";
import { downloadPhoto } from "../features/foods/photo/browser";
import { createFetchOffClient } from "../features/foods/off/client";
import { fetchOffMicros, fetchOpenPrices } from "../features/nutrition/net";
import { createFdcClient, FDC_SECRET } from "../features/foods/reference/usda";
import type { IsoDate } from "@sinew/domain";

/*
  What leaves the device with a request, for every client that holds a secret (docs/SECURITY.md): the key only where the
  service wants it, nothing kept in the HTTP cache, no cookies, and no failure that repeats the key.
*/

const KEY = "synthetic-key-1234567890";
const day = "2026-12-24" as IsoDate;

/** Runs `call` against a fetch that fails quoting everything it was given, as a careless browser or proxy could. */
async function spy(call: (fetch: typeof globalThis.fetch) => Promise<unknown>, answer: () => Response | Promise<Response>) {
  const seen: { url: string; init: RequestInit }[] = [];
  const result = await call((async (url: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} });
    return answer();
  }) as typeof fetch);
  return { seen, result };
}

const clients = {
  gemini: (fetch: typeof globalThis.fetch) => createFetchAiClient({ fetch, readSecrets: async () => ({ [AI_PROVIDER_INFO.gemini.secret]: KEY }) }).complete({ provider: "gemini", model: "m" }, { system: "s", text: "t", images: [] }),
  intervals: (fetch: typeof globalThis.fetch) => createFetchIcuClient({ fetch }).check({ athleteId: "i1", apiKey: KEY }, day),
  usda: (fetch: typeof globalThis.fetch) => createFdcClient({ fetch, readSecrets: async () => ({ [FDC_SECRET]: KEY }) }).search("rice"),
} as const;

describe("clients that hold a secret", () => {
  for (const [name, call] of Object.entries(clients)) {
    it(`${name}: no HTTP cache, no cookies, and the key only where the service wants it`, async () => {
      const { seen } = await spy(call, () => new Response("{}"));
      expect(seen).toHaveLength(1);
      expect(seen[0]?.init).toMatchObject({ cache: "no-store", credentials: "omit" });
      // USDA documents the key as a parameter of the address; the others take it in a header.
      expect(seen[0]?.url.includes(KEY)).toBe(name === "usda");
    });

    it(`${name}: a failure never repeats the key`, async () => {
      for (const answer of [() => new Response(`bad key ${KEY}`, { status: 403 }), () => new Response(`{"error":{"message":"API key ${KEY} not valid"}}`, { status: 400 }), () => Promise.reject(new TypeError(`Failed to fetch https://x/?api_key=${KEY}`)), () => new Response(`<html>${KEY}`)]) {
        const { result } = await spy(call, answer);
        expect(JSON.stringify(result)).not.toContain(KEY);
      }
    });

    it(`${name}: an endless answer is refused, not read to the end`, async () => {
      const endless = () => new Response(new ReadableStream<Uint8Array<ArrayBuffer>>({ pull: (controller) => controller.enqueue(new Uint8Array(1_000_000)) }));
      const { result } = await spy(call, endless);
      expect(JSON.stringify(result).length).toBeLessThan(500);
    });
  }
});

describe("other requests", () => {
  it("Open Prices and the micronutrients of Open Food Facts get the barcode and no cookie", async () => {
    for (const call of [(fetch: typeof globalThis.fetch) => fetchOpenPrices("8076800195057", "EUR", fetch), (fetch: typeof globalThis.fetch) => fetchOffMicros("8076800195057", "f", fetch)]) {
      const { seen } = await spy(call, () => new Response("{}"));
      expect(seen).toHaveLength(1);
      expect(seen[0]?.init).toMatchObject({ credentials: "omit" });
      expect(seen[0]?.url).toContain("8076800195057");
    }
  });

  it("Open Food Facts gets no cookie", async () => {
    const { seen } = await spy((fetch) => createFetchOffClient({ fetch }).product("8000000000000", "it"), () => new Response("{}"));
    expect(seen[0]?.init).toMatchObject({ credentials: "omit" });
  });

  it("a private picture is downloaded without leaving it, or its signed address, in the HTTP cache", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("x"));
    await downloadPhoto("https://p.supabase.co/signed?token=t");
    expect(fetcher).toHaveBeenCalledWith("https://p.supabase.co/signed?token=t", { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    fetcher.mockRestore();
  });
});
