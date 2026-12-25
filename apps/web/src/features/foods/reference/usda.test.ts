import { describe, expect, it, vi } from "vitest";
import sample from "./fixtures/search-greek-yogurt.json";
import { candidatesFromSearch, carbsFromRecords, createFdcClient, densityFromPortions, microsFromNutrients, per100FromNutrients, referenceErrorKey, FDC_SECRET } from "./usda";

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
    // Fibre is not in this record, so the carbohydrate stays «by difference» and it is said.
    expect(found[0]?.derived).toEqual(["carbs-may-include-fibre", "salt-from-sodium"]);
  });

  it("reads fibre when the record has it; sodium 37 mg gives 0.0925 g of salt, kept as 0.093 (three decimals)", () => {
    // 3.43 g by difference - 0.2 g of fibre = 3.23 g available.
    expect(found[1]?.per100).toEqual({ kcal: 54, protein: 9.53, carbs: 3.23, fat: 0.24, fibre: 0.2, saturated: 0.145, salt: 0.093 });
  });
});

describe("vitamins and minerals", () => {
  const n = (nutrientNumber: string, unitName: string, value: number) => ({ nutrientNumber, unitName, value });
  it("reads a real record (spinach, raw, fdcId 168462, 24/12/2026); vitamin A = 0 + 5630/6 + 0 = 938.333 µg RE", () => {
    const spinach = [n("319", "UG", 0), n("301", "MG", 99), n("306", "MG", 558), n("303", "MG", 2.71), n("334", "UG", 0), n("321", "UG", 5630), n("322", "UG", 0), n("435", "UG", 194), n("430", "UG", 483), n("328", "UG", 0)];
    expect(microsFromNutrients(spinach)).toEqual({ calcium: 99, potassium: 558, iron: 2.71, folate: 194, vitaminK: 483, vitaminD: 0, vitaminA: 938.333 });
  });
  it("another unit is not read (vitamin D in IU), and vitamin A with a missing part stays unknown", () => {
    expect(microsFromNutrients([n("324", "IU", 40), n("328", "IU", 40), n("319", "UG", 46), n("321", "UG", 1)])).toEqual({});
  });
});

describe("carbohydrate", () => {
  const n = (number: string, value: number) => ({ nutrientNumber: number, unitName: "G", value });
  it("is the available one of European labels: «by difference» (205) minus fibre (291)", () => {
    expect(per100FromNutrients([n("205", 60.3), n("291", 24.9)])).toEqual({ per100: { carbs: 35.4, fibre: 24.9 }, derived: ["carbs-net-of-fibre"] });
  });
  it("with no fibre in the record it stays as it is, and says it may include fibre", () => {
    expect(per100FromNutrients([n("205", 60.3)])).toEqual({ per100: { carbs: 60.3 }, derived: ["carbs-may-include-fibre"] });
  });
  it("with fibre 0 nothing is subtracted and nothing is said; rounding never makes it negative", () => {
    expect(per100FromNutrients([n("205", 5), n("291", 0)])).toEqual({ per100: { carbs: 5, fibre: 0 }, derived: [] });
    expect(per100FromNutrients([n("205", 42.12), n("291", 42.8)]).per100.carbs).toBe(0);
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

describe("carbohydrates of records read by id", () => {
  // The shapes are the ones of the official specification (fdc_api.yaml 1.0.0); the values of 171312 are those of the real search fixture.
  const short = { fdcId: 171312, foodNutrients: [{ number: "205", name: "Carbohydrate, by difference", amount: 3.43, unitName: "G" }, { number: 291, amount: 0.2, unitName: "G" }] };
  const full = { fdcId: 171312, foodNutrients: [{ amount: 3.43, nutrient: { id: 1005, number: "205", unitName: "g" } }, { amount: 0.2, nutrient: { number: "291", unitName: "g" } }] };

  it("reads the short and the full form alike, fibre still inside the total", () => {
    for (const record of [short, full]) expect(carbsFromRecords([record])).toEqual(new Map([["171312", { total: 3.43, fibre: 0.2 }]]));
  });

  it("a record without fibre has it unknown, never 0; junk is left out", () => {
    expect(carbsFromRecords([{ fdcId: 5, foodNutrients: [{ number: "205", amount: 60, unitName: "G" }, { number: "291", unitName: "G" }] }, null, { fdcId: "6" }, 3])).toEqual(new Map([["5", { total: 60, fibre: null }]]));
    expect(carbsFromRecords({ error: "x" }).size).toBe(0);
  });

  it("asks for twenty records at a time, each once, only the two nutrients; ids that are not ids are never sent", async () => {
    const asked: URL[] = [];
    const client = createFdcClient({ fetch: async (url) => { asked.push(new URL(String(url))); return new Response(JSON.stringify([short]), { status: 200 }); }, readSecrets: async () => ({}) });
    const ids = [...Array.from({ length: 21 }, (_, i) => String(i + 1)), "1", "../evil", "1&x=2"];
    const answer = await client.carbs(ids);
    expect(answer.ok && [...answer.value.keys()]).toEqual(["171312"]);
    expect(asked.map((u) => u.searchParams.get("fdcIds")?.split(",").length)).toEqual([20, 1]);
    expect(asked[0]?.pathname).toBe("/fdc/v1/foods");
    expect(asked[0]?.searchParams.get("nutrients")).toBe("205,291");
    expect(asked.map(String).join()).not.toContain("evil");
  });

  it("the first failure stops the reading; an answer that is not a list is invalid", async () => {
    let calls = 0;
    const limited = createFdcClient({ fetch: async () => { calls += 1; return new Response("{}", { status: 429 }); }, readSecrets: async () => ({}) });
    expect(await limited.carbs(Array.from({ length: 50 }, (_, i) => String(i + 1)))).toEqual({ ok: false, error: { kind: "rate-limited", demoKey: true } });
    expect(calls).toBe(1);
    const odd = createFdcClient({ fetch: reply(200, { foods: [] }), readSecrets: async () => ({}) });
    expect(await odd.carbs(["1"])).toMatchObject({ ok: false, error: { kind: "invalid" } });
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

/*
  Densities worked by hand from the SR Legacy table `food_portion.csv` (FoodData_Central_sr_legacy_food_csv_2018-04, read 24/12/2026).
  1 US cup = 236.5882365 ml, 1 US fl oz = 29.5735295625 ml, 1 tbsp = fl oz / 2, 1 tsp = fl oz / 6.
*/
describe("density of a food from the portions of its own record (SNW-2515)", () => {
  const secrets = (value: Record<string, string>) => async () => value;
  const portion = (modifier: string, gramWeight: number, amount = 1) => ({ amount, modifier, gramWeight, measureUnit: { name: "undetermined" } });

  it("milk, whole 3.25 % (171265): 244 g per cup -> 244 / 236.5882 = 1.0313 g/ml, and the fl oz and tbsp portions agree", () => {
    const d = densityFromPortions({ foodPortions: [portion("cup", 244), portion("fl oz", 30.5), portion("tbsp", 15)] });
    expect(d).toBeCloseTo(1.0313, 3);
  });

  it("olive oil (171413): 216 g per cup = 0.913 g/ml; orange juice (169098): 248 g per cup and 31 g per fl oz both give 1.048 g/ml", () => {
    expect(densityFromPortions({ foodPortions: [portion("cup", 216)] })).toBeCloseTo(0.913, 3);
    expect(densityFromPortions({ foodPortions: [portion("cup", 248), portion("fl oz", 31)] })).toBeCloseTo(1.048, 3);
  });

  it("uses the biggest volume (the least rounding) and reads a quantity of more than one", () => {
    // 4 fl oz = 118.294 ml weighing 122 g -> 1.0313 g/ml
    expect(densityFromPortions({ foodPortions: [portion("fl oz", 122, 4)] })).toBeCloseTo(1.0313, 3);
  });

  it("reads the unit from the measure unit when the modifier is empty (Foundation records)", () => {
    expect(densityFromPortions({ foodPortions: [{ amount: 1, modifier: "", gramWeight: 218, measureUnit: { name: "cup" } }] })).toBeCloseTo(0.9214, 3);
  });

  it("is unknown (null) when portions disagree by more than 5 %, as for a record with two different products", () => {
    expect(densityFromPortions({ foodPortions: [portion("fl oz", 30, 5), portion("fl oz", 152, 5)] })).toBeNull();
  });

  it("is unknown when the portions are of a bulk food (cup, chopped), of pieces, or absent", () => {
    expect(densityFromPortions({ foodPortions: [portion("cup, chopped", 117)] })).toBeNull();
    expect(densityFromPortions({ foodPortions: [portion("slice", 30)] })).toBeNull();
    expect(densityFromPortions({ foodPortions: [] })).toBeNull();
    expect(densityFromPortions({})).toBeNull();
    expect(densityFromPortions(null)).toBeNull();
  });

  it("is unknown for values that cannot be a density (0, negative, over 3 g/ml)", () => {
    expect(densityFromPortions({ foodPortions: [portion("cup", 0)] })).toBeNull();
    expect(densityFromPortions({ foodPortions: [portion("cup", 900)] })).toBeNull();
  });

  it("the client asks for one record by id with the person's key and reads its density", async () => {
    let asked = "";
    const client = createFdcClient({ fetch: async (url) => { asked = String(url); return new Response(JSON.stringify({ foodPortions: [portion("cup", 244)] }), { status: 200 }); }, readSecrets: secrets({ [FDC_SECRET]: "mykey1234567890abcdef" }) });
    const result = await client.density("171265");
    expect(result.ok && result.value).toBeCloseTo(1.0313, 3);
    expect(asked).toContain("/fdc/v1/food/171265?");
    expect(asked).toContain("api_key=mykey1234567890abcdef");
    const limited = await createFdcClient({ fetch: reply(429), readSecrets: secrets({}) }).density("171265");
    expect(limited).toEqual({ ok: false, error: { kind: "rate-limited", demoKey: true } });
  });
});
