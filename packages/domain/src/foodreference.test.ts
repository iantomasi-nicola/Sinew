import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { createFood, referenceUrl, type FoodInput, type FoodReferenceInput } from "./food";

const reference: FoodReferenceInput = { provider: "usda-fdc", id: "170903", name: "Yogurt, Greek, plain, nonfat", dataType: "SR Legacy", accessedAt: "2026-11-05" as IsoDate };
const base: FoodInput = { id: "f1", name: "Yogurt greco 0%", basis: "g", per100: { kcal: 59 }, source: "reference", reference };

describe("food reference record", () => {
  it("keeps the record and builds the page address from the id only", () => {
    const made = createFood(base);
    expect(made.ok && made.value.reference).toEqual(reference);
    expect(made.ok && made.value.confirmed).toBe(true);
    expect(referenceUrl(reference)).toBe("https://fdc.nal.usda.gov/fdc-app.html#/food-details/170903/nutrients");
  });

  it("a food that does not use a reference has none (existing records unchanged)", () => {
    const made = createFood({ id: "f2", name: "Pane", basis: "g", per100: {}, source: "user" });
    expect(made.ok && made.value.reference).toBeNull();
  });

  it("the source «reference» needs its record", () => {
    expect(createFood({ ...base, reference: null })).toEqual({ ok: false, error: "invalid-reference" });
    expect(createFood({ id: "f3", name: "x", basis: "g", per100: {}, source: "reference" })).toEqual({ ok: false, error: "invalid-reference" });
  });

  it.each([
    ["a provider that is not known", { provider: "other" }],
    ["an id that is not a number", { id: "1/../x" }],
    ["an empty name", { name: " " }],
    ["a data type that is not a reference one", { dataType: "Branded" }],
    ["a date that does not exist", { accessedAt: "2026-02-30" }],
  ])("rejects %s", (_label, patch) => {
    expect(createFood({ ...base, source: "ai-estimate", reference: { ...reference, ...patch } as never })).toEqual({ ok: false, error: "invalid-reference" });
  });
});
