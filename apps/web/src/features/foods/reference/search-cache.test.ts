import { describe, expect, it, vi } from "vitest";
import sample from "./fixtures/search-greek-yogurt.json";
import { createMemorySearchCache, createStorageSearchCache, SEARCH_CACHE_DAYS } from "./search-cache";
import { createFdcClient, FDC_SECRET } from "./usda";

/* The searches of the reference database are kept per query, with their date: fewer requests with the shared key (30 an hour) and the generic foods already searched work offline (SNW-723). */

const KEY = "mykey1234567890abcdef";
const DAY = 24 * 60 * 60 * 1000;
const answer = (): Response => new Response(JSON.stringify(sample), { status: 200 });

function setup(options: { fetch?: typeof fetch } = {}) {
  const clock = { now: 1_800_000_000_000 };
  const cache = createMemorySearchCache(() => clock.now);
  const fetcher = vi.fn<typeof fetch>(options.fetch ?? (async () => answer()));
  const client = createFdcClient({ fetch: fetcher, readSecrets: async () => ({ [FDC_SECRET]: KEY }), searchCache: cache, now: () => clock.now, isOnline: () => true });
  return { clock, cache, fetcher, client };
}

describe("the cache of USDA searches", () => {
  it("answers a repeated search from the device, whatever the case or spaces, without asking again", async () => {
    const { client, fetcher } = setup();
    const first = await client.search("Yogurt, Greek");
    const second = await client.search("  yogurt, greek ");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(first.ok && first.value.length).toBe(2);
  });

  it("asks again once the copy is older than the limit, and keeps the new one", async () => {
    const { client, fetcher, clock } = setup();
    await client.search("rice");
    clock.now += (SEARCH_CACHE_DAYS - 1) * DAY;
    await client.search("rice");
    expect(fetcher).toHaveBeenCalledTimes(1);
    clock.now += 2 * DAY;
    await client.search("rice");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("serves an old copy when the request does not arrive, but never hides a refusal of the service", async () => {
    const { client, fetcher, clock } = setup();
    await client.search("rice");
    clock.now += 90 * DAY;
    fetcher.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const offline = await client.search("rice");
    expect(offline.ok && offline.value.length).toBe(2);
    fetcher.mockResolvedValueOnce(new Response("{}", { status: 429 }));
    expect(await client.search("rice")).toEqual({ ok: false, error: { kind: "rate-limited", demoKey: false } });
  });

  it("keeps nothing of a failed search, and never the key, the address or anything but the answer", async () => {
    const failing = setup({ fetch: async () => new Response("{}", { status: 503 }) });
    await failing.client.search("rice");
    expect(await failing.cache.read("rice")).toBeNull();

    const store = new Map<string, string>();
    const cache = createStorageSearchCache({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }, () => 1);
    const client = createFdcClient({ fetch: async () => answer(), readSecrets: async () => ({ [FDC_SECRET]: KEY }), searchCache: cache, now: () => 1 });
    await client.search("rice");
    const kept = [...store.values()].join("");
    expect(kept).not.toContain(KEY);
    expect(kept).not.toContain("api_key");
    expect(kept).not.toContain("api.nal.usda.gov");
  });

  it("keeps at most a few dozen searches, dropping the oldest, and ignores a damaged store", async () => {
    const store = new Map<string, string>();
    let now = 1;
    const cache = createStorageSearchCache({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }, () => now);
    for (let i = 0; i < 60; i += 1) {
      now += 1;
      await cache.write(`q${String(i)}`, sample);
    }
    expect(await cache.read("q0")).toBeNull();
    expect(await cache.read("q59")).not.toBeNull();
    store.set([...store.keys()][0] ?? "", "{not json");
    expect(await cache.read("q59")).toBeNull();
    await expect(cache.write("again", sample)).resolves.toBeUndefined();
  });
});
