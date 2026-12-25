import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createExtraItem, createMoney, createPrice, createQuantity, isIsoDate, PRICE_SOURCES, type IsoDate } from "@sinew/domain";
import { extraPurchaseFromData, extraPurchaseToData, foodPriceFromData, foodPriceToData, PRICE_COLLECTION_SCHEMAS, shoppingExtraFromData, shoppingExtraToData, type FoodPrice } from "./price-records";
import { validateRecord } from "./record";
import { stamp, uuid } from "./test-support/fixtures";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const price = (source: (typeof PRICE_SOURCES)[number], confirmed: boolean): FoodPrice => {
  const money = createMoney(230, "EUR");
  const per = createQuantity(1, "kg");
  if (!money.ok || !per.ok) throw new Error("fixture");
  const made = createPrice(money.value, per.value, source, day("2026-10-20"), confirmed);
  if (!made.ok) throw new Error(made.error);
  return { id: uuid(1), foodId: uuid(2), price: made.value };
};

describe("food_prices bridge", () => {
  it.each(PRICE_SOURCES.flatMap((s) => [[s, true], [s, false]] as const))("keeps source %s and confirmed=%s through the round trip", (source, confirmed) => {
    const p = price(source, confirmed);
    const back = foodPriceFromData(JSON.parse(JSON.stringify(foodPriceToData(p))));
    expect(back).toEqual({ ok: true, value: p });
  });

  it("an AI estimate stays an estimate and a typed price stays confirmed", () => {
    const ai = foodPriceFromData(foodPriceToData(price("ai-estimate", false)));
    expect(ai.ok && ai.value.price).toMatchObject({ source: "ai-estimate", confirmed: false });
    const typed = foodPriceFromData({ ...(foodPriceToData(price("user", true)) as object), confirmed: false });
    expect(typed.ok && typed.value.price.confirmed).toBe(true); // a user price is confirmed by definition
  });

  it.each([
    ["null", null],
    ["a bad date", { ...(foodPriceToData(price("user", true)) as object), asOf: "2026-02-30" }],
    ["a currency that does not exist", { ...(foodPriceToData(price("user", true)) as object), money: { minor: 100, currency: "XXX" } }],
    ["a reference quantity of zero", { ...(foodPriceToData(price("user", true)) as object), per: { amount: 0, unit: "kg" } }],
    ["a fractional amount of cents", { ...(foodPriceToData(price("user", true)) as object), money: { minor: 1.5, currency: "EUR" } }],
    ["an unknown source", { ...(foodPriceToData(price("user", true)) as object), source: "rumor" }],
  ])("refuses %s with a one-line message", (_n, data) => {
    const r = foodPriceFromData(data);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("\n");
  });
});

describe("shopping_extras bridge", () => {
  it("round trips an extra with and without a price and a repeat interval", () => {
    const money = createMoney(399, "EUR");
    if (!money.ok) throw new Error("money");
    for (const input of [{ id: uuid(5), name: "Bin bags" }, { id: uuid(6), name: "Detergent", expectedPrice: money.value, repeatEveryDays: 30 }]) {
      const made = createExtraItem(input);
      if (!made.ok) throw new Error(made.error);
      expect(shoppingExtraFromData(JSON.parse(JSON.stringify(shoppingExtraToData(made.value))))).toEqual({ ok: true, value: made.value });
    }
    const bare = createExtraItem({ id: uuid(5), name: "Bin bags" });
    if (!bare.ok) throw new Error("bare");
    expect(Object.keys(shoppingExtraToData(bare.value) as object).sort()).toEqual(["id", "name"]);
  });

  it("the factory refuses a blank name, a long name and a repeat that is not a whole positive number of days", () => {
    expect(createExtraItem({ id: "e", name: "  " })).toEqual({ ok: false, error: "invalid-name" });
    expect(createExtraItem({ id: "e", name: "x".repeat(121) })).toEqual({ ok: false, error: "invalid-name" });
    expect(createExtraItem({ id: " ", name: "ok" })).toEqual({ ok: false, error: "invalid-id" });
    for (const repeat of [0, -1, 1.5, Number.NaN, 4000]) expect(createExtraItem({ id: "e", name: "ok", repeatEveryDays: repeat })).toEqual({ ok: false, error: "invalid-repeat" });
  });

  it("never throws on hostile data", () => {
    fc.assert(fc.property(fc.anything(), (data) => {
      const r = shoppingExtraFromData(data);
      if (!r.ok) expect(r.error).not.toContain("\n");
    }));
  });
});

describe("extra_purchases bridge", () => {
  const bought = day("2026-11-03");
  it("round trips the last purchase of an extra, with and without what was paid", () => {
    const paid = createMoney(450, "EUR");
    if (!paid.ok) throw new Error("money");
    for (const input of [{ id: uuid(8), extraId: uuid(6), day: bought }, { id: uuid(8), extraId: uuid(6), day: bought, paid: paid.value }, { id: uuid(8), extraId: uuid(6), day: bought, paid: paid.value, paidSource: "typed" as const }, { id: uuid(8), extraId: uuid(6), day: bought, paid: paid.value, paidSource: "expected" as const }]) {
      expect(extraPurchaseFromData(JSON.parse(JSON.stringify(extraPurchaseToData(input))))).toEqual({ ok: true, value: input });
    }
    expect(Object.keys(extraPurchaseToData({ id: uuid(8), extraId: uuid(6), day: bought }) as object).sort()).toEqual(["day", "extraId", "id"]);
  });

  it.each([
    ["a day that does not exist", { id: uuid(8), extraId: uuid(6), day: "2026-02-30" }],
    ["a missing extra", { id: uuid(8), day: bought }],
    ["an unknown source of the amount", { id: uuid(8), extraId: uuid(6), day: bought, paid: { minor: 100, currency: "EUR" }, paidSource: "guess" }],
    ["a fractional amount of cents paid", { id: uuid(8), extraId: uuid(6), day: bought, paid: { minor: 1.5, currency: "EUR" } }],
  ])("refuses %s with a one-line message", (_n, data) => {
    const r = extraPurchaseFromData(data);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("\n");
  });

  it("never throws on hostile data and validates through validateRecord", () => {
    fc.assert(fc.property(fc.anything(), (data) => {
      const r = extraPurchaseFromData(data);
      if (!r.ok) expect(r.error).not.toContain("\n");
    }));
    const record = { collection: "extra_purchases", id: uuid(8), hlc: stamp(3), deleted: false, data: { id: uuid(8), extraId: uuid(6), day: bought } };
    expect(validateRecord(record, PRICE_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord({ ...record, data: { id: uuid(8) } }, PRICE_COLLECTION_SCHEMAS).ok).toBe(false);
  });
});

describe("collection registration", () => {
  it("both collections validate through validateRecord", () => {
    const good = { collection: "food_prices", id: uuid(1), hlc: stamp(1), deleted: false, data: foodPriceToData(price("user", true)) };
    expect(validateRecord(good, PRICE_COLLECTION_SCHEMAS).ok).toBe(true);
    expect(validateRecord({ ...good, data: { id: uuid(1) } }, PRICE_COLLECTION_SCHEMAS).ok).toBe(false);
    const extra = { collection: "shopping_extras", id: uuid(7), hlc: stamp(2), deleted: false, data: { id: uuid(7), name: "Bin bags" } };
    expect(validateRecord(extra, PRICE_COLLECTION_SCHEMAS).ok).toBe(true);
  });
});
