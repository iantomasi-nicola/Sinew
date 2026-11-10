import { createMoney, type Money } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { receiptOf } from "./receipt";

function eur(cents: number): Money {
  const made = createMoney(cents, "EUR");
  if (!made.ok) throw new Error("money");
  return made.value;
}

describe("receiptOf", () => {
  it("is not a total at all, never zero, when nothing bought has a price", () => {
    expect(receiptOf([{}, {}], [{}])).toEqual({ total: null, estimated: false, missing: 3 });
    expect(receiptOf([], [])).toEqual({ total: null, estimated: false, missing: 0 });
  });

  it("adds what was paid and counts what has no price", () => {
    // 2,40 + 1,50 = 3,90 EUR; one purchase without a price.
    expect(receiptOf([{ paid: eur(240) }, { paid: eur(150) }, {}], [])).toEqual({ total: eur(390), estimated: false, missing: 1 });
  });

  it("an extra's expected price makes the total an estimate", () => {
    // 2,40 paid + 2,50 expected = 4,90, estimated.
    expect(receiptOf([{ paid: eur(240) }], [{ expectedPrice: eur(250) }])).toEqual({ total: eur(490), estimated: true, missing: 0 });
  });

  it("a price in another currency is not added: it is counted as missing", () => {
    const usd = createMoney(500, "USD");
    if (!usd.ok) throw new Error("money");
    expect(receiptOf([{ paid: usd.value }, { paid: eur(100) }], [])).toEqual({ total: eur(100), estimated: false, missing: 1 });
  });
});
