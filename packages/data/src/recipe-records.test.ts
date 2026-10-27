import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createQuantity, createRecipe, type Quantity, type Recipe, type Unit } from "@sinew/domain";
import { DOMAIN_COLLECTION_SCHEMAS, recipeFromData, recipeToData } from "./domain-records";
import { validateRecord } from "./record";
import { stamp, uuid } from "./test-support/fixtures";

const qty = (amount: number, unit: Unit): Quantity => {
  const made = createQuantity(amount, unit);
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const recipe = (overrides: Partial<Parameters<typeof createRecipe>[0]> = {}): Recipe => {
  const made = createRecipe({
    id: uuid(1), name: "Rice and chicken", servings: 2,
    ingredients: [{ foodId: uuid(2), quantity: qty(200, "g") }, { foodId: uuid(3), quantity: qty(100, "g") }],
    ...overrides,
  });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};

describe("recipes: round trip through createRecipe", () => {
  it("writes and reads back the same recipe, with and without the optional fields", () => {
    const plain = recipe();
    expect(recipeFromData(recipeToData(plain))).toEqual({ ok: true, value: plain });
    const full = recipe({ method: "Boil, then fry.", timeMinutes: 25 });
    expect(recipeFromData(JSON.parse(JSON.stringify(recipeToData(full))))).toEqual({ ok: true, value: full });
  });

  it("holds for generated recipes", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.array(fc.record({ amount: fc.double({ min: 0.001, max: 5000, noNaN: true }), unit: fc.constantFrom<Unit>("g", "kg", "ml", "l", "piece", "pack") }), { minLength: 1, maxLength: 8 }),
        (servings, rows) => {
          const r = recipe({ servings, ingredients: rows.map((row, i) => ({ foodId: uuid(100 + i), quantity: qty(row.amount, row.unit) })) });
          expect(recipeFromData(JSON.parse(JSON.stringify(recipeToData(r))))).toEqual({ ok: true, value: r });
        },
      ),
      { seed: 20261105, numRuns: 200 },
    );
  });

  it("ignores fields written by a newer app version", () => {
    const data = { ...(recipeToData(recipe()) as Record<string, unknown>), rating: 5, ingredients: [{ foodId: uuid(2), quantity: { amount: 200, unit: "g", note: "x" }, optional: true }] };
    const read = recipeFromData(data);
    expect(read.ok).toBe(true);
  });
});

describe("recipes: hostile or malformed data never becomes a recipe", () => {
  const good = recipeToData(recipe()) as Record<string, unknown>;
  const ing = (extra: object) => [{ foodId: uuid(2), quantity: { amount: 200, unit: "g" }, ...extra }];
  it.each([
    ["servings 0", { servings: 0 }],
    ["fractional servings", { servings: 2.5 }],
    ["no ingredients", { ingredients: [] }],
    ["empty name", { name: "  " }],
    ["negative time", { timeMinutes: -5 }],
    ["uppercase id", { id: uuid(255).toUpperCase() }],
    ["ingredient with an unknown unit", { ingredients: [{ foodId: uuid(2), quantity: { amount: 1, unit: "stone" } }] }],
    ["ingredient of zero quantity", { ingredients: ing({ quantity: { amount: 0, unit: "g" } }) }],
    ["the same food twice", { ingredients: [...ing({}), ...ing({})] }],
    ["ingredient food id not a uuid", { ingredients: [{ foodId: "rice", quantity: { amount: 1, unit: "g" } }] }],
    ["ingredients not an array", { ingredients: "rice" }],
    ["null", null],
    ["a string", "recipe"],
  ])("rejects %s with one readable line and no exception", (_label, patch) => {
    const data = patch !== null && typeof patch === "object" && !Array.isArray(patch) ? { ...good, ...patch } : patch;
    const read = recipeFromData(data);
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.error.includes("\n")).toBe(false);
  });
});

describe("recipes reach the gate of the store", () => {
  it("a valid recipe record passes and a broken one is refused with the reason", () => {
    const record = (data: unknown) => ({ collection: "recipes", id: uuid(1), data, hlc: stamp(1), deleted: false });
    expect(validateRecord(record(recipeToData(recipe())), DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    const broken = validateRecord(record({ ...(recipeToData(recipe()) as object), servings: 0 }), DOMAIN_COLLECTION_SCHEMAS);
    expect(broken.ok).toBe(false);
  });
});
