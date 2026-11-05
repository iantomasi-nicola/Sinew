import { describe, expect, it } from "vitest";
import { atwaterKcal, coherenceIssues, mergeEstimates } from "./checks";

/* Every expected number is worked out by hand in the comment next to it. */

describe("Atwater energy", () => {
  it("4 x 10.3 + 4 x 3.64 + 9 x 0.37 = 41.2 + 14.56 + 3.33 = 59.09 kcal", () => {
    expect(atwaterKcal({ protein: 10.3, carbs: 3.64, fat: 0.37 })).toBeCloseTo(59.09, 5);
  });
  it("fibre counts 2 kcal/g: 4 x 0 + 4 x 50 + 9 x 0 + 2 x 10 = 220", () => {
    expect(atwaterKcal({ protein: 0, carbs: 50, fat: 0, fibre: 10 })).toBe(220);
  });
  it("is unknown when a macro is unknown (never 0)", () => {
    expect(atwaterKcal({ protein: 5, carbs: 5 })).toBeNull();
  });
});

describe("coherence of a set of values", () => {
  it("the real yogurt of the database passes: 61 kcal against 59.09", () => {
    expect(coherenceIssues({ kcal: 61, protein: 10.3, carbs: 3.64, fat: 0.37, sugars: 3.27, saturated: 0.108, salt: 0.09 })).toEqual([]);
  });
  it("120 kcal with 6.5 / 20 / 1.2 passes (4 x 6.5 + 4 x 20 + 9 x 1.2 = 116.8, gap 3.2)", () => {
    expect(coherenceIssues({ kcal: 120, protein: 6.5, carbs: 20, fat: 1.2 })).toEqual([]);
  });
  it("250 kcal against 116.8 is flagged (gap 133.2 is above 20 and above 15 % = 17.52)", () => {
    expect(coherenceIssues({ kcal: 250, protein: 6.5, carbs: 20, fat: 1.2 }).map((i) => i.code)).toEqual(["atwater"]);
  });
  it("tolerance is the larger of 20 kcal and 15 %: Atwater 400, kcal 455 passes (gap 55 below 60), 470 does not (70)", () => {
    const base = { protein: 25, carbs: 50, fat: 11.1 }; // 100 + 200 + 99.9 = 399.9
    expect(coherenceIssues({ ...base, kcal: 455 })).toEqual([]);
    expect(coherenceIssues({ ...base, kcal: 470 }).map((i) => i.code)).toEqual(["atwater"]);
  });
  it("on a small energy the absolute 20 kcal wins: Atwater 59.09, kcal 78 passes (gap 18.9 above 15 % = 8.9 but below 20)", () => {
    expect(coherenceIssues({ kcal: 78, protein: 10.3, carbs: 3.64, fat: 0.37 })).toEqual([]);
  });
  it("no energy check without all three macros", () => {
    expect(coherenceIssues({ kcal: 900, protein: 1 })).toEqual([]);
  });
  it("sugars above carbohydrate (20.6 over 20, beyond 0.5 of rounding) are flagged, 20.4 are not", () => {
    expect(coherenceIssues({ carbs: 20, sugars: 20.6 }).map((i) => i.code)).toEqual(["sugars-over-carbs"]);
    expect(coherenceIssues({ carbs: 20, sugars: 20.4 })).toEqual([]);
  });
  it("saturated fat above fat is flagged", () => {
    expect(coherenceIssues({ fat: 3, saturated: 4 }).map((i) => i.code)).toEqual(["saturated-over-fat"]);
  });
  it("salt above 30 g per 100 g is flagged, 15 g (soy sauce) is not", () => {
    expect(coherenceIssues({ salt: 45 }).map((i) => i.code)).toEqual(["salt-high"]);
    expect(coherenceIssues({ salt: 15 })).toEqual([]);
  });
});

describe("two models", () => {
  const answer = (fill: Record<string, number | string>, confidence: "low" | "medium" | "high" | null = "medium") => ({ fill, corrections: {}, confidence, reason: null }) as never;

  it("one answer is used as it is, with nothing to compare", () => {
    const merged = mergeEstimates([answer({ kcal: 61 })]);
    expect(merged?.models).toBe(1);
    expect(merged?.answer.fill).toEqual({ kcal: 61 });
    expect(merged?.discordant.size).toBe(0);
  });

  it("agreeing values: kcal 120 and 124 give 122 (difference 4 is below 10), protein 6 and 6.4 give 6.2, nothing flagged, confidence stays", () => {
    const merged = mergeEstimates([answer({ kcal: 120, protein: 6 }), answer({ kcal: 124, protein: 6.4 })]);
    expect(merged?.answer.fill).toMatchObject({ kcal: 122, protein: 6.2 });
    expect(merged?.discordant.size).toBe(0);
    expect(merged?.answer.confidence).toBe("medium");
    expect(merged?.models).toBe(2);
  });

  it("disagreement: kcal 60 and 80 differ by 20, above 10 and above 15 % of 80 = 12: flagged, middle value 70, confidence low", () => {
    const merged = mergeEstimates([answer({ kcal: 60 }, "high"), answer({ kcal: 80 }, "high")]);
    expect(merged?.discordant.get("kcal")).toEqual({ a: 60, b: 80 });
    expect(merged?.answer.fill.kcal).toBe(70);
    expect(merged?.answer.confidence).toBe("low");
  });

  it("a small absolute gap on a small number is not a disagreement: fat 0.2 and 0.9 differ by 0.7, below 1 g", () => {
    expect(mergeEstimates([answer({ fat: 0.2 }), answer({ fat: 0.9 })])?.discordant.size).toBe(0);
  });

  it("a nutrient only one model gave is kept, and the lowest confidence of the two is used", () => {
    const merged = mergeEstimates([answer({ fibre: 2 }, "low"), answer({ kcal: 100 }, "high")]);
    expect(merged?.answer.fill).toMatchObject({ kcal: 100, fibre: 2 });
    expect(merged?.answer.confidence).toBe("low");
  });

  it("sizes and the aisle come from the main (last) answer, and from the other when the main has none", () => {
    const merged = mergeEstimates([answer({ aisle: "dairy", packAmount: 500 }), answer({ aisle: "pantry" })]);
    expect(merged?.answer.fill).toMatchObject({ aisle: "pantry", packAmount: 500 });
  });

  it("nothing in, nothing out", () => {
    expect(mergeEstimates([])).toBeNull();
  });
});
