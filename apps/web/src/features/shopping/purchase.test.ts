import type { ShoppingRow } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { eur, FOODS, ID, must, qty } from "../../test-support/kitchen";
import { actualPurchase, proposedPurchase } from "./purchase";

/* Pasta: 500 g packs. The list says: 140 g missing -> 1 pack (500 g), 2.40 per pack. Numbers worked out by hand. */
const pasta = FOODS.find((f) => f.id === ID.pasta);
if (pasta === undefined) throw new Error("fixture");
const row: Pick<ShoppingRow, "purchase" | "toBuy" | "cost"> = {
  toBuy: qty(140, "g"),
  purchase: { packs: 1, quantity: qty(500, "g"), leftover: qty(360, "g") },
  cost: { money: eur(240), estimated: false },
};

describe("actualPurchase", () => {
  it("two packs paid 4.50: stock 1000 g, complete, price 2.25 per pack entered by the person", () => {
    const a = must(actualPurchase(pasta, row, qty(2, "pack"), eur(450)));
    expect(a.quantity).toEqual(qty(1000, "g"));
    expect(a.paid).toEqual(eur(450));
    expect(a.complete).toBe(true);
    expect(a.observed).toEqual({ money: eur(225), per: qty(1, "pack") });
  });

  it("less than missing is partial: 100 g of 140 g, and 1.00 paid is 10.00 per kg", () => {
    const a = must(actualPurchase(pasta, row, qty(100, "g"), eur(100)));
    expect(a.quantity).toEqual(qty(100, "g"));
    expect(a.complete).toBe(false);
    expect(a.observed).toEqual({ money: eur(1000), per: qty(1, "kg") });
  });

  it("exactly what is missing is complete", () => {
    expect(must(actualPurchase(pasta, row, qty(140, "g"), null)).complete).toBe(true);
  });

  it("without a total there is no price observation and paid stays unknown, never zero", () => {
    const a = must(actualPurchase(pasta, row, qty(1, "pack"), null));
    expect(a.paid).toBeNull();
    expect(a.observed).toBeNull();
  });

  it("refuses a zero quantity and a unit it cannot convert", () => {
    expect(actualPurchase(pasta, row, qty(0, "g"), null)).toEqual({ ok: false, error: "not-a-quantity" });
    expect(actualPurchase(pasta, row, qty(2, "piece"), null)).toEqual({ ok: false, error: "unit-needs-size" });
  });

  it("proposedPurchase records the price only when it is a real one", () => {
    expect(proposedPurchase(row).paid).toEqual(eur(240));
    expect(proposedPurchase({ ...row, cost: { money: eur(240), estimated: true } }).paid).toBeNull();
    expect(proposedPurchase({ ...row, cost: null }).paid).toBeNull();
  });
});
