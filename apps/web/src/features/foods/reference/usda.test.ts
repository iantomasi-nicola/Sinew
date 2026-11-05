import { describe, expect, it, vi } from "vitest";
import sample from "./fixtures/search-greek-yogurt.json";
import { candidatesFromSearch, createFdcClient, per100FromNutrients, referenceErrorKey, FDC_SECRET } from "./usda";

/*
  The fixture is a reduced copy of a REAL answer of FoodData Central (5/11/2026, query «greek yogurt plain nonfat»).
  Expected numbers are worked out by hand from the values in it.
*/

const reply = (status: number, body: unknown = {}): typeof fetch => async () => new Response(JSON.stringify(body), { status });

describe("values per 100 g from a real record", () => {
  const found = candidatesFromSearch(sample);

  it("keeps the two records that have an energy value and leaves out the one without", () => {
    expect(found.map((c) => c.id)).toEqual(["330137", "171312"]);
    expect(found[0]).toMatchObject({ name: "Yogurt, Greek, plain, nonfat", dataType: "Foundation" });
    expect(found[1]?.dataType).toBe("SR Legacy");
  });

  it("reads kcal (not the kJ entry), macros, sugars, saturated; salt is sodium 36 mg x 2.5 / 1000 = 0.09 g; fibre absent stays absent", () => {
    expect(found[0]?.per100).toEqual({ kcal: 61, protein: 10.3, carbs: 3.64, fat: 0.37, sugars: 3.27, saturated: 0.108, salt: 0.09 });
    expect(found[0]?.per100).not.toHaveProperty("fibre");
    expect(found[0]?.derived).toEqual(["salt-from-sodium"]);
  });

  it("reads fibre when the record has it; sodium 37 mg gives 0.0925 g of salt, kept as 0.093 (three decimals)", () => {
    expect(found[1]?.per100).toEqual({ kcal: 54, protein: 9.53, carbs: 3.43, fat: 0.24, fibre: 0.2, saturated: 0.145, salt: 0.093 });
  });
});

describe("energy", () => {
  const n = (number: string, unitName: string, value: number) => ({ nutrientNumber: number, unitName, value });
  it("with only kJ: 256 kJ / 4.184 = 61.2 kcal, and it says so", () => {
    expect(per100FromNutrients([n("268", "kJ", 256)])).toEqual({ per100: { kcal: 61.2 }, derived: ["kcal-from-kj"] });
  });
  it("kcal wins over kJ and over Atwater", () => {
    expect(per100FromNutrients([n("268", "kJ", 999), n("957", "KCAL", 70), n("208", "KCAL", 61)]).per100.kcal).toBe(61);
  });
  it("Atwater kcal is the fallback when there is no 208", () => {
    expect(per100FromNutrients([n("268", "kJ", 999), n("958", "KCAL", 58)])).toEqual({ per100: { kcal: 58 }, derived: ["kcal-atwater"] });
  });
  it("a kJ value under the energy number is never read as kcal", () => {
    expect(per100FromNutrients([n("208", "kJ", 256)]).per100.kcal).toBeUndefined();
  });
  it("sodium in grams or a negative or textual value is ignored", () => {
    expect(per100FromNutrients([n("307", "G", 0.036), n("203", "G", -1), { nutrientNumber: "204", unitName: "G", value: "2" }]).per100).toEqual({});
  });
});

describe("the client", () => {
  const secrets = (value: Record<string, string>) => async () => value;
  it("uses the person's key, asks only for Foundation and SR Legacy and reads the records", async () => {
    let asked = "";
    const client = createFdcClient({ fetch: async (url) => { asked = String(url); return new Response(JSON.stringify(sample), { status: 200 }); }, readSecrets: secrets({ [FDC_SECRET]: "mykey1234567890abcdef" }) });
    const result = await client.search("yogurt, Greek, plain, nonfat");
    expect(result.ok && result.value.length).toBe(2);
    expect(asked).toContain("api_key=mykey1234567890abcdef");
    expect(asked).toContain("dataType=Foundation,SR%20Legacy");
    expect(asked).toContain("query=yogurt%2C%20Greek%2C%20plain%2C%20nonfat");
    expect(await client.usesDemoKey()).toBe(false);
  });

  it("without a key it uses DEMO_KEY and says so in a rate limit", async () => {
    const client = createFdcClient({ fetch: reply(429), readSecrets: secrets({}) });
    expect(await client.usesDemoKey()).toBe(true);
    const result = await client.search("rice");
    expect(result).toEqual({ ok: false, error: { kind: "rate-limited", demoKey: true } });
    expect(result.ok ? "" : referenceErrorKey(result.error)).toBe("ref.error.rate-limited.demo");
  });

  it.each([
    [429, "rate-limited"],
    [403, "auth"],
    [401, "auth"],
    [503, "server"],
    [400, "invalid"],
  ])("status %i is %s", async (status, kind) => {
    const result = await createFdcClient({ fetch: reply(status), readSecrets: secrets({ [FDC_SECRET]: "k".repeat(30) }) }).search("rice");
    expect(result).toEqual({ ok: false, error: { kind, demoKey: false } });
  });

  it("a request that never arrives while the device says it is online is «blocked or not arrived» (network), with the error's name, never «offline»", async () => {
    const key = secrets({ [FDC_SECRET]: "k".repeat(30) });
    const result = await createFdcClient({ fetch: async () => { throw new TypeError("Failed to fetch"); }, readSecrets: key, isOnline: () => true }).search("x");
    expect(result).toEqual({ ok: false, error: { kind: "network", demoKey: false, detail: "TypeError" } });
    expect(result.ok ? "" : referenceErrorKey(result.error)).toBe("ref.error.network");
  });

  it("the same failure while the device says it has no connection is «offline» (also through navigator.onLine)", async () => {
    const key = secrets({ [FDC_SECRET]: "k".repeat(30) });
    const failing: typeof fetch = async () => { throw new TypeError("Failed to fetch"); };
    expect(await createFdcClient({ fetch: failing, readSecrets: key, isOnline: () => false }).search("x")).toMatchObject({ ok: false, error: { kind: "offline" } });
    const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      expect(await createFdcClient({ fetch: failing, readSecrets: key }).search("x")).toMatchObject({ ok: false, error: { kind: "offline" } });
    } finally {
      spy.mockRestore();
    }
  });

  it("a body that cannot be read as JSON is invalid, never a network failure, even when the device is offline", async () => {
    const key = secrets({ [FDC_SECRET]: "k".repeat(30) });
    expect(await createFdcClient({ fetch: async () => new Response("<html>", { status: 200 }), readSecrets: key, isOnline: () => false }).search("x")).toEqual({ ok: false, error: { kind: "invalid", demoKey: false } });
  });

  it("a stop is aborted and a slow answer is timeout", async () => {
    const key = secrets({ [FDC_SECRET]: "k".repeat(30) });
    const stopped = new AbortController();
    stopped.abort();
    expect((await createFdcClient({ fetch: reply(200), readSecrets: key }).search("x", stopped.signal))).toMatchObject({ ok: false, error: { kind: "aborted" } });
    const never: typeof fetch = (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    expect((await createFdcClient({ fetch: never, readSecrets: key, timeoutMs: 20 }).search("x"))).toMatchObject({ ok: false, error: { kind: "timeout" } });
  });

  it("an answer with nothing usable is an empty list, not an error", async () => {
    const result = await createFdcClient({ fetch: reply(200, { foods: [{ fdcId: "x" }, null] }), readSecrets: secrets({}) }).search("x");
    expect(result).toEqual({ ok: true, value: [] });
  });
});
