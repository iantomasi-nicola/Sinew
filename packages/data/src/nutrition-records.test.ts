import { createFoodMicros } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { findSpendBudget, foodMicrosFromData, foodMicrosToData, readOffMicros, readOpenPrices, SPENDING_SETTINGS_ID, spendBudgetFromData, spendBudgetToData } from "./index";
import { stamp, uuid } from "./test-support/fixtures";

const answer = (body: unknown, status = 200) => ({ status, text: typeof body === "string" ? body : JSON.stringify(body) });

describe("spending settings", () => {
  const data = { every: "month", amount: { minor: 30_000, currency: "EUR" } };
  it("round trips, and refuses a zero, a wrong period and a wrong currency in one line", () => {
    const read = spendBudgetFromData(data);
    expect(read.ok && spendBudgetToData(read.value)).toEqual(data);
    for (const bad of [{ ...data, amount: { minor: 0, currency: "EUR" } }, { ...data, every: "year" }, { ...data, amount: { minor: 5, currency: "XXX" } }, null, "x"]) {
      const r = spendBudgetFromData(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).not.toContain("\n");
    }
  });
  it("no record and a deleted record are «no budget»; an unreadable one is an error, not «no budget»", () => {
    const record = (deleted: boolean, value: unknown) => ({ collection: "spending_settings", id: SPENDING_SETTINGS_ID, data: value, deleted, updatedAt: stamp(1) }) as unknown as Parameters<typeof findSpendBudget>[0][number];
    expect(findSpendBudget([])).toEqual({ ok: true, value: null });
    expect(findSpendBudget([record(true, null)])).toEqual({ ok: true, value: null });
    expect(findSpendBudget([record(false, data)]).ok).toBe(true);
    expect(findSpendBudget([record(false, {})]).ok).toBe(false);
  });
});

describe("food micronutrients", () => {
  it("round trips each value with its source and refuses an unknown nutrient or a source that is not a reading", () => {
    const data = { foodId: uuid(1), per100: { calcium: { value: 120, source: "label" }, vitaminD: { value: 0.75, source: "open-food-facts" } } };
    const read = foodMicrosFromData(data);
    expect(read.ok && foodMicrosToData(read.value)).toEqual(data);
    expect(foodMicrosFromData({ ...data, per100: { sodium: { value: 1, source: "label" } } }).ok).toBe(false);
    expect(foodMicrosFromData({ ...data, per100: { calcium: { value: 1, source: "ai-estimate" } } }).ok).toBe(false);
    expect(foodMicrosFromData({ ...data, per100: {} }).ok).toBe(false);
  });

  it("reads Open Food Facts in grams (values of a real soy drink, 24/12/2026) into mg and µg", () => {
    const nutriments = { calcium_100g: 0.12, calcium_unit: "mg", "vitamin-d_100g": 7.5e-7, "vitamin-b12_100g": "3.8e-7", "vitamin-b2_100g": 0.00021, iron_100g: "", zinc_100g: -1, magnesium_100g: 5000 };
    const made = createFoodMicros(uuid(1), {
      calcium: { value: 120, source: "open-food-facts" },
      vitaminD: { value: 0.75, source: "open-food-facts" },
      vitaminB12: { value: 0.38, source: "open-food-facts" },
      vitaminB2: { value: 0.21, source: "open-food-facts" },
    });
    expect(readOffMicros(answer({ product: { nutriments } }), uuid(1))).toEqual(made);
  });

  it("a product without micronutrients is `null`, a failure is an error in words", () => {
    expect(readOffMicros(answer({ product: { nutriments: { fat_100g: 1 } } }), uuid(1))).toEqual({ ok: true, value: null });
    expect(readOffMicros(answer("<html>", 200), uuid(1))).toMatchObject({ ok: false, error: { kind: "invalid-json" } });
    expect(readOffMicros(answer({}, 404), uuid(1))).toMatchObject({ ok: false, error: { kind: "not-found" } });
    expect(readOffMicros(answer({ product: [] }), uuid(1))).toMatchObject({ ok: false, error: { kind: "invalid-payload" } });
  });
});

describe("Open Prices", () => {
  const row = { type: "PRODUCT", price: 1.2, currency: "EUR", date: "2026-08-09", price_per: null, price_is_discounted: false, price_without_discount: null, duplicate_of: null, product: { product_quantity: 500, product_quantity_unit: "g" }, location: { osm_name: "Super U", osm_brand: "Super U", osm_address_city: "Lyon", osm_address_country_code: "fr" } };
  it("reads the price of a package, newest first, with where and when", () => {
    const r = readOpenPrices(answer({ items: [row, { ...row, price: 0.69, price_is_discounted: true, price_without_discount: 0.79, date: "2026-12-15", location: null }] }), "EUR");
    expect(r).toEqual({
      ok: true,
      value: {
        skipped: 0,
        prices: [
          { money: { minor: 79, currency: "EUR" }, day: "2026-12-15", discounted: false, pack: { amount: 500, unit: "g" }, shop: null, city: null, country: null },
          { money: { minor: 120, currency: "EUR" }, day: "2026-08-09", discounted: false, pack: { amount: 500, unit: "g" }, shop: "Super U", city: "Lyon", country: "FR" },
        ],
      },
    });
  });
  it("leaves out and counts another currency, a price by weight, a duplicate, an impossible day or amount and junk", () => {
    const bad = [{ ...row, currency: "USD" }, { ...row, price_per: "KILOGRAM" }, { ...row, duplicate_of: 7 }, { ...row, date: "2026-02-30" }, { ...row, price: 0 }, { ...row, price: "x" }, null, 5];
    expect(readOpenPrices(answer({ items: bad }), "EUR")).toEqual({ ok: true, value: { prices: [], skipped: bad.length } });
  });
  it("a row that lacks the optional fields altogether is still a price", () => {
    const r = readOpenPrices(answer({ items: [{ price: 1, currency: "EUR", date: "2026-10-01", location: { osm_name: "Negozio" } }] }), "EUR");
    expect(r.ok && r.value.prices).toEqual([{ money: { minor: 100, currency: "EUR" }, day: "2026-10-01", discounted: false, pack: null, shop: "Negozio", city: null, country: null }]);
  });
  it("a pack without a size stays unknown, and a failure is an error", () => {
    const r = readOpenPrices(answer({ items: [{ ...row, product: { product_quantity: null, product_quantity_unit: null } }] }), "EUR");
    expect(r.ok && r.value.prices[0]?.pack).toBeNull();
    expect(readOpenPrices(answer({}, 429), "EUR")).toMatchObject({ ok: false, error: { kind: "rate-limited" } });
    expect(readOpenPrices(answer({ detail: "x" }), "EUR")).toMatchObject({ ok: false, error: { kind: "invalid-payload" } });
  });
});
