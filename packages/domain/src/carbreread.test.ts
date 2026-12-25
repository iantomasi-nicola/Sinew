import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate } from "./calendar";
import { mayCountFibreAsCarbs, rereadCarbs } from "./carbreread";
import { createFood, type Food, type FoodInput } from "./food";

/** An invented food whose values were taken from a record read on `day`. */
function food(day: string, over: Partial<FoodInput> = {}): Food {
  if (!isIsoDate(day)) throw new Error("bad test date");
  const made = createFood({ id: "f1", name: "Lentils", basis: "g", source: "reference", per100: { kcal: 352, protein: 24.6, carbs: 63.4, fat: 1.06, fibre: 10.7 }, reference: { provider: "usda-fdc", id: "172420", name: "Lentils, raw", dataType: "SR Legacy", accessedAt: day }, ...over });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

describe("mayCountFibreAsCarbs", () => {
  it("a record read up to the day of the correction is worth reading again, a later one is not", () => {
    expect(mayCountFibreAsCarbs(food("2026-11-05"))).toBe(true);
    expect(mayCountFibreAsCarbs(food("2026-12-24"))).toBe(true);
    expect(mayCountFibreAsCarbs(food("2026-12-25"))).toBe(false);
  });

  it.each([
    ["no record", { reference: null, source: "user" as const }],
    ["fibre unknown", { per100: { kcal: 352, carbs: 63.4 } }],
    ["fibre 0", { per100: { kcal: 352, carbs: 63.4, fibre: 0 } }],
    ["carbohydrates unknown", { per100: { kcal: 352, fibre: 10.7 } }],
    ["values per 100 ml", { basis: "ml" as const }],
  ])("nothing to propose: %s", (_label, over) => {
    expect(mayCountFibreAsCarbs(food("2026-11-05", over))).toBe(false);
  });
});

describe("rereadCarbs", () => {
  it("the stored total becomes the net (by hand: 63.4 − 10.7 = 52.7; 60.3 − 24.9 = 35.4; 3.43 − 0.2 = 3.23)", () => {
    expect(rereadCarbs(63.4, { total: 63.4, fibre: 10.7 })).toEqual({ kind: "change", before: 63.4, after: 52.7 });
    expect(rereadCarbs(60.3, { total: 60.3, fibre: 24.9 })).toEqual({ kind: "change", before: 60.3, after: 35.4 });
    expect(rereadCarbs(3.43, { total: 3.43, fibre: 0.2 })).toEqual({ kind: "change", before: 3.43, after: 3.23 });
  });

  it("a value already net, or written by the person, is left alone", () => {
    expect(rereadCarbs(52.7, { total: 63.4, fibre: 10.7 })).toEqual({ kind: "same", why: "net" });
    expect(rereadCarbs(58, { total: 63.4, fibre: 10.7 })).toEqual({ kind: "same", why: "edited" });
  });

  it("a record without the fibre (or without the carbohydrates) changes nothing: unknown is not 0", () => {
    expect(rereadCarbs(63.4, { total: 63.4, fibre: null })).toEqual({ kind: "same", why: "no-fibre" });
    expect(rereadCarbs(63.4, { total: null, fibre: 10.7 })).toEqual({ kind: "same", why: "no-fibre" });
    expect(rereadCarbs(63.4, { total: 63.4, fibre: 0 })).toEqual({ kind: "same", why: "net" });
  });

  it("property: reading twice changes nothing the second time, and a change is always downwards", () => {
    const grams = fc.integer({ min: 0, max: 100_000 }).map((n) => n / 1000);
    fc.assert(fc.property(grams, grams, (total, fibre) => {
      const first = rereadCarbs(total, { total, fibre });
      if (first.kind !== "change") return;
      expect(first.after).toBeLessThan(first.before);
      expect(first.after).toBeGreaterThanOrEqual(0);
      expect(rereadCarbs(first.after, { total, fibre })).toEqual({ kind: "same", why: "net" });
    }), { numRuns: 1000 });
  });
});
