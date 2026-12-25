import { createFood, createMoney, optimizeFill, type Food, type OptimizeInput } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { runOptimize } from "./run";

/*
  The search runs in a Web Worker: what is sent and what comes back go through the structured clone. The same search on the cloned input must give
  the very same answer as on the original, or the worker would answer differently from the page.
*/
const must = <T,>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};
const food = (id: string, name: string, kcal: number, protein: number, carbs: number, fat: number, role: Food["role"]): Food => must(createFood({ id, name, basis: "g", source: "user", per100: { kcal, protein, carbs, fat }, role }));
const FOODS = [food("f1", "Pollo", 165, 31, 0, 3.6, "P"), food("f2", "Riso", 130, 2.7, 28, 0.3, "C"), food("f3", "Broccoli", 34, 2.8, 7, 0.4, "V"), food("f4", "Olio", 884, 0, 0, 100, "F")];
const input = (): OptimizeInput => {
  let n = 0;
  return {
    fill: {
      days: ["2026-11-02", "2026-11-03", "2026-11-04"] as never,
      slots: ["breakfast", "lunch", "dinner"],
      limits: { kcal: { min: 1600, max: 2000 }, protein: { min: 100 } },
      foods: new Map(FOODS.map((f) => [f.id, f])),
      recipes: new Map(),
      plan: [],
      newIds: Array.from({ length: 4000 }, () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, "0")}`),
    },
    prices: new Map(),
    currency: "EUR",
    priority: "limits",
    budget: must(createMoney(1000, "EUR")),
  } as OptimizeInput;
};

describe("the search through the structured clone", () => {
  it("gives the same proposals on a cloned input as on the original (three days)", () => {
    const direct = optimizeFill(input());
    const cloned = optimizeFill(structuredClone(input()));
    expect(cloned).toEqual(direct);
    expect(direct.ok && direct.value.proposals.length).toBeGreaterThan(0);
    // And the answer survives the trip back.
    expect(structuredClone(direct)).toEqual(direct);
  });

  it("without Workers the same function answers on the page's thread, and cancelling stops the answer", async () => {
    const run = runOptimize(input());
    const answer = await run.result;
    expect(answer).toEqual(optimizeFill(input()));
    const cancelled = runOptimize(input());
    cancelled.cancel();
    const settled = await Promise.race([cancelled.result.then(() => "answered"), new Promise((r) => setTimeout(() => r("silent"), 100))]);
    expect(settled).toBe("silent");
  });
});
