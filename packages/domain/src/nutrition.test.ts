import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isNutrientKey, isReliable, NUTRIENT_KEYS, perPortion, scaleNutrients, sumNutrients, unknownNutrients, type NutrientAmounts } from "./nutrition";

const amounts = (o: Partial<Record<(typeof NUTRIENT_KEYS)[number], number | null>>): NutrientAmounts => ({ ...unknownNutrients(), ...o });

describe("unknown is not zero", () => {
  it("starts with every nutrient unknown and recognises only real keys", () => {
    expect(Object.values(unknownNutrients()).every((v) => v === null)).toBe(true);
    expect(isNutrientKey("salt")).toBe(true);
    expect(isNutrientKey("magic")).toBe(false);
  });

  it("scaling keeps unknown as unknown and multiplies the rest", () => {
    const scaled = scaleNutrients(amounts({ kcal: 100, salt: null, protein: 0 }), 2.5);
    expect(scaled.kcal).toBe(250);
    expect(scaled.protein).toBe(0); // a real zero stays a zero
    expect(scaled.salt).toBeNull();
  });
});

describe("totals with coverage, worked out by hand", () => {
  // A: 800 kcal, salt 1 g. B: 200 kcal, salt unknown. C: 0 kcal, salt 0.5 g.
  const a = amounts({ kcal: 800, protein: 40, salt: 1 });
  const b = amounts({ kcal: 200, protein: 10, salt: null });
  const c = amounts({ kcal: 0, protein: 0, salt: 0.5 });

  it("adds only what is known and says how much of the energy that covers", () => {
    const t = sumNutrients([a, b]);
    expect(t.kcal).toEqual({ total: 1000, coverage: 1 });
    expect(t.protein).toEqual({ total: 50, coverage: 1 });
    expect(t.salt.total).toBe(1);
    expect(t.salt.coverage).toBeCloseTo(0.8, 12); // 800 of 1000 kcal have a salt value
    expect(t.fibre).toEqual({ total: 0, coverage: 0 }); // nobody knows it: not "0 g of fibre", but 0% covered
  });

  it("a part with no energy does not change the share of energy covered", () => {
    const t = sumNutrients([a, b, c]);
    expect(t.salt.total).toBe(1.5);
    expect(t.salt.coverage).toBeCloseTo(0.8, 12);
  });

  it("when nothing has energy the share is by number of parts; an empty list is complete", () => {
    const t = sumNutrients([amounts({ kcal: 0, salt: 1 }), amounts({ kcal: 0 })]);
    expect(t.salt.coverage).toBe(0.5);
    expect(sumNutrients([]).salt).toEqual({ total: 0, coverage: 1 });
  });

  it("a total is reliable only above the minimum coverage", () => {
    const t = sumNutrients([a, b]);
    expect(isReliable(t.salt, 0.6)).toBe(true);
    expect(isReliable(t.salt, 0.9)).toBe(false);
  });

  it("per portion divides the total and keeps the coverage", () => {
    const p = perPortion(sumNutrients([a, b]), 4);
    expect(p.kcal.total).toBe(250);
    expect(p.salt.coverage).toBeCloseTo(0.8, 12);
  });
});

describe("unknown energy is not complete energy (audit M2)", () => {
  it("reproduction from the Foods screen: one of two parts without kcal leaves kcal half covered", () => {
    const t = sumNutrients([
      { kcal: 350, protein: 12, carbs: 72, fat: 1.5, fibre: null, sugars: null, saturated: null, salt: null },
      { kcal: null, protein: 10, carbs: null, fat: null, fibre: null, sugars: null, saturated: null, salt: null },
    ]);
    expect(t.kcal).toEqual({ total: 350, coverage: 0.5 });
    // Protein is known in both parts: complete, whatever the energy.
    expect(t.protein).toEqual({ total: 22, coverage: 1 });
    // Carbs: the part with energy covers its half; the part without energy and without carbs adds nothing.
    expect(t.carbs.coverage).toBe(0.5);
  });

  it("no part with kcal: kcal coverage is 0; some: the share of parts that have it", () => {
    expect(sumNutrients([amounts({ protein: 1 }), amounts({ protein: 2 })]).kcal).toEqual({ total: 0, coverage: 0 });
    const t = sumNutrients([amounts({ kcal: 800, salt: 1 }), amounts({ kcal: 200 }), amounts({ salt: 2 }), amounts({})]);
    expect(t.kcal.coverage).toBe(0.5);
    // Salt, by hand: the two parts with energy are half of the parts and 800 of their 1000 kcal have salt
    // (0.5 x 0.8); of the two parts with unknown energy one has salt (1 of 4 parts): 0.4 + 0.25.
    expect(t.salt.coverage).toBeCloseTo(0.65, 12);
  });
});

describe("properties", () => {
  const nutrient = fc.option(fc.double({ min: 0, max: 500, noNaN: true }), { nil: null });
  const part = fc.record({ kcal: fc.option(fc.double({ min: 0, max: 900, noNaN: true }), { nil: null }), protein: nutrient, carbs: nutrient, fat: nutrient, fibre: nutrient, sugars: nutrient, saturated: nutrient, salt: nutrient });
  const parts = fc.array(part, { maxLength: 12 });
  const abs = (n: number): number => (n < 0 ? -n : n);
  const near = (x: number, y: number): boolean => abs(x - y) <= 1e-9 * (abs(x) > abs(y) ? (abs(x) > 1 ? abs(x) : 1) : abs(y) > 1 ? abs(y) : 1);

  it("coverage is always between 0 and 1 and unknown never contributes to the total", () => {
    fc.assert(
      fc.property(parts, (list) => {
        const t = sumNutrients(list as NutrientAmounts[]);
        for (const key of NUTRIENT_KEYS) {
          expect(t[key].coverage).toBeGreaterThanOrEqual(0);
          expect(t[key].coverage).toBeLessThanOrEqual(1 + 1e-12);
          // Audit M2: a part whose energy is unknown and that lacks the datum keeps the coverage below 1 (its weight is
          // unknown, not zero). A part with known zero energy still weighs nothing, as worked out by hand above.
          if (list.some((p) => p.kcal === null && (p as NutrientAmounts)[key] === null)) expect(t[key].coverage).toBeLessThan(1);
          const expected = list.reduce((s, p) => s + ((p as NutrientAmounts)[key] ?? 0), 0);
          expect(near(t[key].total, expected)).toBe(true);
        }
      }),
      { seed: 20261103, numRuns: 300 },
    );
  });

  it("the total of two lists is the sum of their totals", () => {
    fc.assert(
      fc.property(parts, parts, (x, y) => {
        const both = sumNutrients([...x, ...y] as NutrientAmounts[]);
        const tx = sumNutrients(x as NutrientAmounts[]);
        const ty = sumNutrients(y as NutrientAmounts[]);
        for (const key of NUTRIENT_KEYS) expect(near(both[key].total, tx[key].total + ty[key].total)).toBe(true);
      }),
      { seed: 20261104, numRuns: 300 },
    );
  });
});
