import { describe, expect, it } from "vitest";
import { createFood, createFoodMicros, createMealLogEntry, createQuantity, createRecipe, mergeMicros, microReport, microVerdict, type Food, type FoodMicros, type IsoDate, type MealLogEntryInput, type MicroValue, type Result } from "./index";

const must = <T, E>(r: Result<T, E>): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const d = (s: string) => s as IsoDate;
const food = (id: string, kcal: number | null): Food => must(createFood({ id, name: id, basis: "g", per100: { kcal }, source: "user" }));
const g = (n: number) => must(createQuantity(n, "g"));
const off = (value: number): MicroValue => ({ value, source: "open-food-facts" });
const log = (e: MealLogEntryInput) => must(createMealLogEntry(e));
const micros = (id: string, per100: Record<string, MicroValue>): readonly [string, FoodMicros] => [id, must(createFoodMicros(id, per100))];

const foods = new Map([food("milk", 60), food("bread", 250), food("mystery", null)].map((f) => [f.id, f]));
const recipes = new Map([["r", must(createRecipe({ id: "r", name: "Toast", servings: 2, ingredients: [{ foodId: "milk", quantity: g(400) }, { foodId: "bread", quantity: g(100) }] }))]]);

describe("food micronutrients", () => {
  it("refuses an unknown key, a negative or impossible value and an empty card; an absent value stays absent", () => {
    expect(createFoodMicros("f", { sodium: off(1) })).toEqual({ ok: false, error: "invalid-nutrient" });
    expect(createFoodMicros("f", { calcium: off(-1) })).toEqual({ ok: false, error: "invalid-value" });
    expect(createFoodMicros("f", { calcium: off(100_001) })).toEqual({ ok: false, error: "invalid-value" });
    expect(createFoodMicros("f", {})).toEqual({ ok: false, error: "no-values" });
    expect("iron" in must(createFoodMicros("f", { calcium: off(0) })).per100).toBe(false);
  });
  it("a value read on the label survives a database, a database value is refreshed, the rest is kept", () => {
    const held = must(createFoodMicros("f", { calcium: { value: 120, source: "label" }, iron: off(1), zinc: off(2) }));
    const read = must(createFoodMicros("f", { calcium: { value: 99, source: "reference" }, iron: { value: 3, source: "reference" } }));
    expect(mergeMicros(held, read).per100).toEqual({ calcium: { value: 120, source: "label" }, iron: { value: 3, source: "reference" }, zinc: off(2) });
    expect(mergeMicros(undefined, read)).toEqual(read);
  });
});

describe("micronutrient intake", () => {
  const known = new Map([micros("milk", { calcium: off(120), vitaminB12: off(0.4) }), micros("bread", { calcium: off(20) })]);
  const entries = [
    log({ id: "1", day: d("2026-12-01"), slot: "breakfast", ref: { kind: "food", foodId: "milk", quantity: g(250) } }),
    log({ id: "2", day: d("2026-12-01"), slot: "lunch", ref: { kind: "recipe", recipeId: "r", servings: 1 } }),
    log({ id: "3", day: d("2026-12-03"), slot: "dinner", free: { kcal: 730, source: "estimated" } }),
    log({ id: "4", day: d("2026-11-30"), slot: "dinner", ref: { kind: "food", foodId: "milk", quantity: g(1000) } }),
  ];
  it("averages over the logged days, weighs the coverage by energy and orders the sources", () => {
    // By hand: milk 250 + 200 = 450 g (270 kcal, 540 mg Ca, 1.8 µg B12); bread 50 g (125 kcal, 10 mg Ca); free 730 kcal. Two logged days.
    const r = must(microReport(entries, foods, recipes, known, d("2026-12-01"), d("2026-12-07")));
    expect(r.loggedDays).toBe(2);
    const calcium = r.intakes.find((i) => i.key === "calcium");
    expect(calcium?.perDay).toBeCloseTo(275, 9);
    expect(calcium?.coverage).toBeCloseTo(395 / 1125, 9);
    expect(calcium?.sources).toEqual([{ foodId: "milk", amount: 270 }, { foodId: "bread", amount: 5 }]);
    const b12 = r.intakes.find((i) => i.key === "vitaminB12");
    expect(b12?.perDay).toBeCloseTo(0.9, 9);
    expect(b12?.coverage).toBeCloseTo(270 / 1125, 9);
    expect(r.intakes.find((i) => i.key === "iron")).toMatchObject({ perDay: null, coverage: 0, sources: [] });
    expect(r.incomplete.map((x) => x.foodId)).toEqual(["milk", "bread"]);
  });
  it("counts what it cannot read instead of hiding it, and says nothing about a period without entries", () => {
    const gone = [log({ id: "5", day: d("2026-12-01"), slot: "x", ref: { kind: "recipe", recipeId: "gone", servings: 1 } })];
    expect(must(microReport(gone, foods, recipes, known, d("2026-12-01"), d("2026-12-01"))).unreadable).toBe(1);
    const empty = must(microReport([], foods, recipes, known, d("2026-12-01"), d("2026-12-07")));
    expect(empty.loggedDays).toBe(0);
    expect(empty.intakes.every((i) => i.perDay === null)).toBe(true);
    expect(microReport([], foods, recipes, known, d("2026-12-07"), d("2026-12-01"))).toEqual({ ok: false, error: "invalid-period" });
  });
});

describe("against the reference", () => {
  const iron = { low: 11, high: 16 };
  it("never calls missing data a shortfall, and trusts a lower bound that already gets there", () => {
    expect(microVerdict({ perDay: 5, coverage: 0.79 }, iron)).toBe("unknown");
    expect(microVerdict({ perDay: 5, coverage: 0.8 }, iron)).toBe("below");
    expect(microVerdict({ perDay: 12, coverage: 1 }, iron)).toBe("partly");
    expect(microVerdict({ perDay: 16, coverage: 0.1 }, iron)).toBe("reached");
    expect(microVerdict({ perDay: null, coverage: 0 }, iron)).toBe("unknown");
  });
  it("flags only what passes the upper level", () => {
    expect(microVerdict({ perDay: 25, coverage: 1 }, { low: 9.4, high: 16.3, upper: 25 })).toBe("reached");
    expect(microVerdict({ perDay: 25.1, coverage: 0.2 }, { low: 9.4, high: 16.3, upper: 25 })).toBe("above-upper");
  });
});
