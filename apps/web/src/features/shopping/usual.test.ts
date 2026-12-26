import { isIsoDate, type IsoDate, type StockMovement } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { FOODS, ID, qty } from "../../test-support/kitchen";
import { startingQuantity, usualPurchases } from "./usual";

const day = (text: string): IsoDate => {
  if (!isIsoDate(text)) throw new Error("fixture");
  return text;
};
const foods = new Map(FOODS.map((f) => [f.id, f]));
const buy = (id: string, foodId: string, on: string, amount: number, unit: "g" | "l" | "pack"): StockMovement => ({ id, foodId, day: day(on), kind: "purchase", quantity: qty(amount, unit) });

describe("usualPurchases", () => {
  it("lists the foods bought, the latest first, each with the amount of its last purchase", () => {
    const list = usualPurchases([buy("a", ID.pasta, "2026-11-01", 500, "g"), buy("b", ID.milk, "2026-11-02", 1, "l"), buy("c", ID.pasta, "2026-11-02", 1000, "g")], foods);
    // Milk and pasta were both bought on the 2nd: same day, by name (Latte before Pasta); pasta's last purchase is the 1000 g one.
    expect(list.map((u) => [u.food.name, u.quantity])).toEqual([
      ["Latte di prova", qty(1, "l")],
      ["Pasta di prova", qty(1000, "g")],
    ]);
  });

  it("ignores a purchase that was undone and what is not a purchase", () => {
    const list = usualPurchases(
      [
        buy("a", ID.milk, "2026-11-02", 1, "l"),
        { id: "undo", foodId: ID.milk, day: day("2026-11-02"), kind: "reversal", reverses: "a" },
        { id: "c", foodId: ID.pasta, day: day("2026-11-02"), kind: "correction-add", quantity: qty(100, "g") },
      ],
      foods,
    );
    expect(list).toEqual([]);
  });

  it("leaves out a food that no longer exists", () => {
    expect(usualPurchases([buy("a", "gone", "2026-11-02", 1, "pack")], foods)).toEqual([]);
  });
});

describe("startingQuantity", () => {
  const milk = FOODS.find((f) => f.id === ID.milk);
  const eggs = FOODS.find((f) => f.id === ID.eggs);
  if (milk === undefined || eggs === undefined) throw new Error("fixture");

  it("is the last purchase when there is one", () => {
    expect(startingQuantity(milk, [{ food: milk, quantity: qty(2, "l") }])).toEqual(qty(2, "l"));
  });

  it("is one pack when the food is sold in packs and was never bought", () => {
    expect(startingQuantity(eggs, [])).toEqual(qty(1, "pack"));
  });

  it("ignores a last purchase in a unit the food cannot be written in (grams for a drink)", () => {
    expect(startingQuantity(milk, [{ food: milk, quantity: qty(300, "g") }])).toEqual(qty(1, "pack"));
  });
});
