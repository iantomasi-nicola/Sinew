import { describe, expect, it } from "vitest";
import { amountInBasis, conversionFor, createFood, nutrientsOf, type Food, type FoodInput } from "./food";
import { createQuantity, type Quantity, type Unit } from "./quantity";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const qty = (amount: number, unit: Unit): Quantity => value(createQuantity(amount, unit));

const rice: FoodInput = { id: "rice", name: "  Rice  ", basis: "g", per100: { kcal: 350, protein: 7, carbs: 78, fat: 1 }, source: "label" };
const egg = (): Food => value(createFood({ id: "egg", name: "Egg", basis: "g", per100: { kcal: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }, source: "open-food-facts", pieceSize: qty(60, "g") }));

describe("createFood", () => {
  it("trims the name, keeps unknown nutrients as null and confirms a non-generated source by default", () => {
    const f = value(createFood(rice));
    expect(f.name).toBe("Rice");
    expect(f.per100.salt).toBeNull();
    expect(f.per100.fibre).toBeNull();
    expect(f.confirmed).toBe(true);
    expect(f.brand).toBeNull();
  });

  it("a generated estimate starts unconfirmed", () => {
    expect(value(createFood({ ...rice, source: "ai-estimate" })).confirmed).toBe(false);
  });

  it.each([
    ["empty id", { id: " " }, "invalid-id"],
    ["empty name", { name: "   " }, "invalid-name"],
    ["unknown source", { source: "magic" as never }, "invalid-source"],
    ["unknown basis", { basis: "kg" as never }, "invalid-basis"],
    ["negative nutrient", { per100: { kcal: 100, protein: -1 } }, "invalid-nutrient"],
    ["non-finite nutrient", { per100: { kcal: Infinity } }, "invalid-nutrient"],
    ["energy above 900 kcal per 100 g", { per100: { kcal: 901 } }, "invalid-nutrient"],
    ["macros above 100 g per 100 g", { per100: { kcal: 400, protein: 60, carbs: 40, fat: 5 } }, "macros-exceed-100"],
    ["barcode with 9 digits", { barcode: "123456789" }, "invalid-barcode"],
    ["piece in millilitres for a food counted in grams", { pieceSize: qty(60, "ml") }, "invalid-size"],
    ["zero-size pack", { packSize: qty(0, "g") }, "invalid-size"],
  ] as const)("rejects %s", (_label, patch, error) => {
    expect(createFood({ ...rice, ...patch } as FoodInput)).toEqual({ ok: false, error });
  });

  it("accepts the edges: 900 kcal, macros up to 100.5 for label rounding, a 13-digit barcode", () => {
    expect(createFood({ ...rice, per100: { kcal: 900, fat: 100 }, barcode: "5449000000996" }).ok).toBe(true);
    expect(createFood({ ...rice, per100: { kcal: 400, protein: 50.5, carbs: 50 } }).ok).toBe(true);
  });
});

describe("nutrients of a quantity, by hand", () => {
  it("250 g of rice: 875 kcal, 17.5 g protein, 195 g carbs, 2.5 g fat; salt stays unknown", () => {
    const n = value(nutrientsOf(value(createFood(rice)), qty(250, "g")));
    expect(n.kcal).toBeCloseTo(875, 9);
    expect(n.protein).toBeCloseTo(17.5, 9);
    expect(n.carbs).toBeCloseTo(195, 9);
    expect(n.fat).toBeCloseTo(2.5, 9);
    expect(n.salt).toBeNull();
  });

  it("kilograms are converted: 0.25 kg gives the same as 250 g", () => {
    const f = value(createFood(rice));
    expect(value(nutrientsOf(f, qty(0.25, "kg"))).kcal).toBeCloseTo(875, 9);
  });

  it("2 eggs of 60 g are 120 g: 171.6 kcal and 15.12 g protein", () => {
    const n = value(nutrientsOf(egg(), qty(2, "piece")));
    expect(n.kcal).toBeCloseTo(171.6, 9);
    expect(n.protein).toBeCloseTo(15.12, 9);
  });

  it("a pack uses the declared pack size: one 125 g pack at 60 kcal per 100 g is 75 kcal", () => {
    const yogurt = value(createFood({ id: "y", name: "Yogurt", basis: "g", per100: { kcal: 60 }, source: "label", packSize: qty(125, "g") }));
    expect(value(nutrientsOf(yogurt, qty(1, "pack"))).kcal).toBeCloseTo(75, 9);
    expect(value(nutrientsOf(yogurt, qty(0.5, "pack"))).kcal).toBeCloseTo(37.5, 9);
  });

  it("a food counted in millilitres: 1 l of milk at 46 kcal per 100 ml is 460 kcal; a mass is refused", () => {
    const milk = value(createFood({ id: "m", name: "Milk", basis: "ml", per100: { kcal: 46 }, source: "label" }));
    expect(value(nutrientsOf(milk, qty(1, "l"))).kcal).toBeCloseTo(460, 9);
    expect(nutrientsOf(milk, qty(100, "g"))).toEqual({ ok: false, error: "conversion-required" });
  });

  it("pieces without a declared size are refused, never guessed", () => {
    expect(nutrientsOf(value(createFood(rice)), qty(2, "piece"))).toEqual({ ok: false, error: "conversion-required" });
    expect(amountInBasis(value(createFood(rice)), qty(1, "pack"))).toEqual({ ok: false, error: "conversion-required" });
  });

  it("exposes the declared conversion for pieces and packs, and none otherwise", () => {
    expect(conversionFor(egg(), "piece")).toBeDefined();
    expect(conversionFor(egg(), "pack")).toBeUndefined();
    expect(conversionFor(egg(), "g")).toBeUndefined();
  });
});

describe("aisle", () => {
  const base = { id: "f1", name: "Chicken breast", basis: "g" as const, per100: { kcal: 110, protein: 23 }, source: "user" as const };
  it("is null by default, set by the user when given alone, and keeps who set it", () => {
    expect(value(createFood(base))).toMatchObject({ aisle: null, aisleBy: null });
    expect(value(createFood({ ...base, aisle: "meat" }))).toMatchObject({ aisle: "meat", aisleBy: "user" });
    expect(value(createFood({ ...base, aisle: "meat", aisleBy: "ai" }))).toMatchObject({ aisle: "meat", aisleBy: "ai" });
  });
  it("refuses an unknown aisle and a setter without an aisle", () => {
    expect(createFood({ ...base, aisle: "garage" as never })).toEqual({ ok: false, error: "invalid-aisle" });
    expect(createFood({ ...base, aisleBy: "ai" })).toEqual({ ok: false, error: "invalid-aisle" });
    expect(createFood({ ...base, aisle: "meat", aisleBy: "robot" as never })).toEqual({ ok: false, error: "invalid-aisle" });
  });
});

describe("description", () => {
  const base = { id: "f1", name: "Homemade pancakes", basis: "g" as const, per100: { kcal: 220 }, source: "user" as const };
  it("is optional, trimmed, null when blank, and limited in length", () => {
    expect(value(createFood(base)).description).toBeNull();
    expect(value(createFood({ ...base, description: "  2 eggs, skimmed milk, 100 g flour per 4 pancakes  " })).description).toBe("2 eggs, skimmed milk, 100 g flour per 4 pancakes");
    expect(value(createFood({ ...base, description: "   " })).description).toBeNull();
    expect(createFood({ ...base, description: "x".repeat(501) })).toEqual({ ok: false, error: "invalid-description" });
    expect(value(createFood({ ...base, description: "x".repeat(500) })).description).toHaveLength(500);
  });
});
