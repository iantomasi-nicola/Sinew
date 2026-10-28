import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import {
  addMoney, compareMoney, confirmPrice, costOf, createMoney, createPrice, isPriceStale, scaleMoney, sumCosts,
  type Currency, type Money, type Price,
} from "./money";
import { createConversion, createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const eur = (minor: number): Money => value(createMoney(minor, "EUR"));
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};

describe("Money in whole minor units", () => {
  it("rejects fractions, negatives, non-finite numbers and unknown currencies", () => {
    for (const bad of [0.5, -1, NaN, Infinity, 2 ** 53]) expect(createMoney(bad, "EUR")).toEqual({ ok: false, error: "invalid-amount" });
    // @ts-expect-error runtime guard for data that did not come from the type system
    expect(createMoney(100, "XYZ")).toEqual({ ok: false, error: "invalid-currency" });
  });

  it("adds in one currency and refuses to mix currencies", () => {
    expect(value(addMoney(eur(199), eur(1))).minor).toBe(200);
    const usd = value(createMoney(100, "USD"));
    expect(addMoney(eur(100), usd)).toEqual({ ok: false, error: "currency-mismatch" });
    expect(compareMoney(eur(100), usd)).toEqual({ ok: false, error: "currency-mismatch" });
  });

  it("scales with half-up rounding computed by hand", () => {
    expect(value(scaleMoney(eur(230), 0.5)).minor).toBe(115); // 115.0
    expect(value(scaleMoney(eur(199), 0.5)).minor).toBe(100); // 99.5 -> 100
    expect(value(scaleMoney(eur(101), 0.5)).minor).toBe(51); // 50.5 -> 51
    expect(value(scaleMoney(eur(100), 0.004)).minor).toBe(0); // 0.4 -> 0
    expect(value(scaleMoney(eur(100), 0.005)).minor).toBe(1); // 0.5 -> 1
    expect(scaleMoney(eur(100), -1)).toEqual({ ok: false, error: "invalid-factor" });
  });

  it("never produces a non-integer amount", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000 }), fc.double({ min: 0, max: 1000, noNaN: true }), (minor, f) => {
        const scaled = value(scaleMoney(eur(minor), f));
        expect(Number.isInteger(scaled.minor)).toBe(true);
        const exact = minor * f;
        expect(scaled.minor - exact).toBeLessThanOrEqual(0.5 + 1e-6);
        expect(exact - scaled.minor).toBeLessThanOrEqual(0.5 + 1e-6);
      }),
      { seed: 20261028, numRuns: 400 },
    );
  });

  it("addition is exact, commutative and monotone", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1e9 }), fc.integer({ min: 0, max: 1e9 }), (a, b) => {
        const s1 = value(addMoney(eur(a), eur(b)));
        const s2 = value(addMoney(eur(b), eur(a)));
        expect(s1.minor).toBe(a + b);
        expect(s1).toEqual(s2);
        expect(value(compareMoney(s1, eur(a)))).toBeGreaterThanOrEqual(0);
      }),
      { seed: 20261029, numRuns: 300 },
    );
  });
});

describe("Price: provenance, unit and confirmation", () => {
  const perKg = (source: "user" | "observed" | "ai-estimate", confirmed: boolean): Price =>
    value(createPrice(eur(230), qty(1, "kg"), source, day("2026-10-20"), confirmed));

  it("a price the user typed is confirmed by definition; a generated one stays an estimate even when confirmed", () => {
    expect(perKg("user", false).confirmed).toBe(true);
    const ai = perKg("ai-estimate", false);
    expect(ai.confirmed).toBe(false);
    const accepted = confirmPrice(ai);
    expect(accepted.confirmed).toBe(true);
    expect(accepted.source).toBe("ai-estimate");
    expect(costOf(accepted, qty(500, "g"))).toEqual({ ok: true, value: { money: eur(115), estimated: true } });
  });

  it("costs a quantity in another unit of the same dimension, by hand: 250 g at 2.30 EUR/kg = 0.575 -> 58 cents", () => {
    expect(costOf(perKg("user", true), qty(250, "g"))).toEqual({ ok: true, value: { money: eur(58), estimated: false } });
  });

  it("needs a declared conversion to cost across dimensions", () => {
    const price = value(createPrice(eur(300), qty(1, "pack"), "observed", day("2026-10-20"), true));
    expect(costOf(price, qty(2, "piece"))).toEqual({ ok: false, error: "conversion-required" });
    const sixPerPack = value(createConversion(qty(1, "pack"), qty(6, "piece")));
    expect(costOf(price, qty(2, "piece"), sixPerPack)).toEqual({ ok: true, value: { money: eur(100), estimated: false } });
  });

  it("rejects a zero reference quantity", () => {
    expect(createPrice(eur(100), qty(0, "kg"), "user", day("2026-10-20"), true)).toEqual({ ok: false, error: "invalid-reference" });
  });

  it("the total is estimated if any part is", () => {
    const sure = value(costOf(perKg("user", true), qty(1, "kg")));
    const guess = value(costOf(perKg("ai-estimate", false), qty(1, "kg")));
    const total = (currency: Currency) => value(sumCosts([sure, guess], currency));
    expect(total("EUR")).toEqual({ money: eur(460), estimated: true });
    expect(value(sumCosts([sure, sure], "EUR"))).toEqual({ money: eur(460), estimated: false });
    expect(value(sumCosts([], "EUR"))).toEqual({ money: eur(0), estimated: false });
  });

  it("flags a stale price", () => {
    const p = perKg("observed", true);
    // 20 October + 30 days = 19 November: still fresh that day, stale the day after.
    expect(isPriceStale(p, day("2026-11-19"), 30)).toBe(false);
    expect(isPriceStale(p, day("2026-11-20"), 30)).toBe(true);
  });
});

/** Half up of the exact fraction num/den, in integers only: the independent second way for the tests below. */
const halfUpOf = (num: number, den: number): number => (2 * num + den - ((2 * num + den) % (2 * den))) / (2 * den);

describe("half-up on exact half cents (audit M1)", () => {
  const per = (minor: number, amount: number, unit: Unit): Price => value(createPrice(eur(minor), qty(amount, unit), "user", day("2026-10-20"), true));

  it("rounds the reproduced cases up, as the exact fraction says", () => {
    expect(value(scaleMoney(eur(100), 0.285)).minor).toBe(29); // 28.5 exactly
    expect(value(costOf(per(25, 100, "g"), qty(58, "g"))).money.minor).toBe(15); // 14.5
    expect(value(costOf(per(15, 100, "g"), qty(410, "g"))).money.minor).toBe(62); // 61.5
    expect(value(costOf(per(25, 1, "kg"), qty(580, "g"))).money.minor).toBe(15); // 14.5
    expect(value(costOf(per(25, 1, "kg"), qty(1.005, "kg"))).money.minor).toBe(25); // 25.125
    expect(value(costOf(per(200, 1, "kg"), qty(1.0025, "kg"))).money.minor).toBe(201); // 200.5
  });

  it("scales by a fraction without first rounding it to a float", () => {
    expect(value(scaleMoney(eur(3), 1, 6)).minor).toBe(1); // 0.5
    expect(value(scaleMoney(eur(15), 1, 30)).minor).toBe(1); // 0.5
    expect(value(scaleMoney(eur(7), 3, 2)).minor).toBe(11); // 10.5
    expect(scaleMoney(eur(7), 1, 0)).toEqual({ ok: false, error: "invalid-factor" });
    expect(scaleMoney(eur(7), 1, -2)).toEqual({ ok: false, error: "invalid-factor" });
  });

  it("costOf equals the exact fraction rounded half up, per 100 g and per kg", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500 }), fc.integer({ min: 1, max: 1000 }), fc.boolean(), (minor, grams, perKg) => {
        const price = perKg ? per(minor, 1, "kg") : per(minor, 100, "g");
        expect(value(costOf(price, qty(grams, "g"))).money.minor).toBe(halfUpOf(minor * grams, perKg ? 1000 : 100));
      }),
      { seed: 20261030, numRuns: 2000 },
    );
  });

  it("scaleMoney by a decimal factor equals the exact fraction rounded half up", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 0, max: 100_000 }), fc.integer({ min: 0, max: 4 }), (minor, digits, places) => {
        const den = 10 ** places;
        expect(value(scaleMoney(eur(minor), digits / den)).minor).toBe(halfUpOf(minor * digits, den));
        expect(value(scaleMoney(eur(minor), digits, den)).minor).toBe(halfUpOf(minor * digits, den));
      }),
      { seed: 20261031, numRuns: 2000 },
    );
  });
});
