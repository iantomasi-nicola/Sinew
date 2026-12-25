import { describe, expect, it } from "vitest";
import { createDishEstimate, dishFreeIntake, dishTotals, dishWithGrams, dishWithout, type DishEstimate, type DishItem } from "./dishphoto";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const pasta: DishItem = { name: "Pasta", grams: 200, kcal: 300, protein: 10, carbs: 60, fat: 2 };
const sauce: DishItem = { name: "Sugo", grams: 100, kcal: 60, protein: 2, carbs: 8, fat: 3 };
const estimate = (over: Partial<DishEstimate> = {}): DishEstimate => value(createDishEstimate({ name: "Pasta al pomodoro", items: [pasta, sauce], confidence: "medium", reason: "plate seen from above", ...over }));

describe("createDishEstimate", () => {
  it("accepts a plate and freezes it", () => {
    const e = estimate();
    expect(Object.isFrozen(e)).toBe(true);
    expect(e.items).toHaveLength(2);
  });
  it.each([
    [{ name: " " }, "invalid-name"],
    [{ items: [] }, "invalid-items"],
    [{ items: [{ ...pasta, grams: 0 }] }, "invalid-grams"],
    [{ items: [{ ...pasta, grams: 5000 }] }, "invalid-grams"],
    [{ items: [{ ...pasta, kcal: -1 }] }, "invalid-energy"],
    [{ items: [{ ...pasta, fat: Number.NaN }] }, "invalid-macro"],
    [{ items: [{ ...pasta, name: "" }] }, "invalid-name"],
    [{ items: Array.from({ length: 13 }, () => pasta) }, "too-many-items"],
    [{ items: Array.from({ length: 11 }, () => ({ ...pasta, kcal: 4000 })) }, "too-large"],
  ] as const)("refuses %j", (over, error) => {
    expect(createDishEstimate({ name: "x", items: [pasta], confidence: "low", reason: "", ...over } as DishEstimate)).toEqual({ ok: false, error });
  });
});

describe("dishTotals", () => {
  it("adds the items; a macro one item lacks is unknown for the whole plate, never a partial sum", () => {
    expect(dishTotals([pasta, sauce])).toEqual({ grams: 300, kcal: 360, protein: 12, carbs: 68, fat: 5 });
    expect(dishTotals([pasta, { ...sauce, fat: null }]).fat).toBeNull();
    expect(dishTotals([pasta, { ...sauce, fat: null }]).carbs).toBe(68);
  });
});

describe("dishWithGrams / dishWithout", () => {
  it("scales energy and macros in proportion to the corrected grams (independent route: per-gram × grams)", () => {
    const next = value(dishWithGrams(estimate(), 0, 150));
    const perGram = 300 / 200;
    expect(next.items[0]?.kcal).toBeCloseTo(perGram * 150, 10);
    expect(next.items[0]?.carbs).toBeCloseTo((60 / 200) * 150, 10);
    expect(next.items[1]).toEqual(sauce);
  });
  it("keeps an unknown macro unknown when scaling", () => {
    const e = value(createDishEstimate({ name: "x", items: [{ ...pasta, fat: null }], confidence: "low", reason: "" }));
    expect(value(dishWithGrams(e, 0, 100)).items[0]?.fat).toBeNull();
  });
  it("refuses bad grams and unknown items; the last item cannot go", () => {
    expect(dishWithGrams(estimate(), 0, 0)).toEqual({ ok: false, error: "invalid-grams" });
    expect(dishWithGrams(estimate(), 9, 10)).toEqual({ ok: false, error: "unknown-item" });
    expect(value(dishWithout(estimate(), 1)).items).toEqual([pasta]);
    expect(dishWithout(value(dishWithout(estimate(), 1)), 0)).toEqual({ ok: false, error: "invalid-items" });
  });
});

describe("dishFreeIntake", () => {
  it("is always an ESTIMATED entry with the dish's label, rounded", () => {
    const free = value(dishFreeIntake(value(dishWithGrams(estimate(), 0, 155))));
    expect(free).toEqual({ kcal: Math.round(300 * (155 / 200) + 60), protein: Math.round(10 * (155 / 200) + 2), carbs: Math.round(60 * (155 / 200) + 8), fat: Math.round(2 * (155 / 200) + 3), source: "estimated", label: "Pasta al pomodoro" });
  });
  it("uses the name the person typed, and leaves a macro unknown as null", () => {
    const e = value(createDishEstimate({ name: "x", items: [{ ...pasta, protein: null }], confidence: "low", reason: "" }));
    const free = value(dishFreeIntake(e, "Cena di ieri"));
    expect(free.label).toBe("Cena di ieri");
    expect(free.protein).toBeNull();
  });
  it("refuses a plate with no energy (free energy needs kcal above zero)", () => {
    const water = value(createDishEstimate({ name: "Acqua", items: [{ name: "Acqua", grams: 200, kcal: 0, protein: 0, carbs: 0, fat: 0 }], confidence: "high", reason: "" }));
    expect(dishFreeIntake(water)).toEqual({ ok: false, error: "invalid-energy" });
  });
});
