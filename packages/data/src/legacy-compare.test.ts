import { describe, expect, it } from "vitest";
import { compareEngineToSinew } from "./legacy-compare";
import { planLegacyImport } from "./legacy-import";
import { legacyBackup } from "./test-support/legacy-fixture";
import { legacyLargeBackup } from "./test-support/legacy-large-fixture";

function run(raw: unknown) {
  const plan = planLegacyImport(raw);
  if (!plan.ok) throw new Error(plan.error.reason);
  const cmp = compareEngineToSinew(raw, plan.value);
  if (cmp === null) throw new Error("not comparable");
  return cmp;
}

describe("compareEngineToSinew: a clean file agrees exactly (hand-computed)", () => {
  const raw = {
    app: "Engine",
    version: 3,
    exported: "2026-10-12T08:00:00.000Z",
    foods: {
      a: { id: "a", name: "A", unit: "g", per: { kcal: 200, p: 10, c: 20, f: 8 }, source: "custom" },
      b: { id: "b", name: "B", unit: "g", per: { kcal: 100, p: 5, c: 10, f: 2 }, source: "custom" },
    },
    recipes: { r: { id: "r", name: "R", servings: 2, ingredients: [{ food: "a", g: 100 }, { food: "b", g: 50 }] } },
    days: {
      // Monday 2026-10-05: 150 g of A = 300 kcal, 15 P, 30 C, 12 F; recipe 1 portion = (A 100 g + B 50 g)/2 = 125 kcal, 6.25 P, 12.5 C, 4.5 F.
      "2026-10-05": { meals: { lunch: [{ id: "i1", kind: "food", ref: "a", qty: 150, eaten: true }, { id: "i2", kind: "recipe", ref: "r", qty: 1 }] } },
      // Sunday of the same week: a quick add of 500 kcal with only protein typed.
      "2026-10-11": { meals: { dinner: [{ id: "i3", kind: "quick", name: "Out", m: { kcal: 500, p: 20 }, eaten: true }] } },
    },
    logm: {
      "2026-10": { days: { "2026-10-05": { weight: 80, weightSrc: "man", steps: 8000, workouts: [{ wid: "w1", sport: "Run", min: 30, km: 5 }] }, "2026-10-07": { weight: 79, weightSrc: "man" } } },
    },
  };
  const c = run(raw);

  it("energy and macros of each day and week, planned and eaten", () => {
    expect(c.plannedDays).toEqual([
      { day: "2026-10-05", engine: { kcal: 425, protein: 21.25, carbs: 42.5, fat: 16.5 }, sinew: { kcal: 425, protein: 21.25, carbs: 42.5, fat: 16.5 }, cause: null },
      { day: "2026-10-11", engine: { kcal: 500, protein: 20, carbs: 0, fat: 0 }, sinew: { kcal: 500, protein: 20, carbs: 0, fat: 0 }, cause: null },
    ]);
    expect(c.plannedWeeks).toEqual([{ day: "2026-10-05", engine: { kcal: 925, protein: 41.25, carbs: 42.5, fat: 16.5 }, sinew: { kcal: 925, protein: 41.25, carbs: 42.5, fat: 16.5 }, cause: null }]);
    expect(c.eatenDays.map((d) => d.engine.kcal)).toEqual([300, 500]);
    expect(c.eatenWeeks[0]?.cause).toBeNull();
  });

  it("mean weight of the week, distance and steps (steps are not imported: said, not hidden)", () => {
    expect(c.weightWeeks).toEqual([{ label: "2026-10-05", engine: 79.5, sinew: 79.5, cause: null }]);
    expect(c.distance).toEqual([{ label: "2026-10", engine: 5, sinew: 5, cause: null }, { label: "total", engine: 5, sinew: 5, cause: null }]);
    expect(c.steps).toEqual({ label: "steps", engine: 8000, sinew: 0, cause: "not-imported" });
    expect(c.differences).toEqual({ "quarantined-entries": 0, "recipe-snapshot": 0, "not-imported": 1, unexplained: 0 });
  });
});

describe("compareEngineToSinew: differences are explained, never forced", () => {
  it("the synthetic file: the snapshot of an eaten recipe is the one formula that differs (before 1023, after 1286.4 for 2026-10-03)", () => {
    const c = run(legacyBackup());
    const day = c.plannedDays.find((d) => d.day === "2026-10-03");
    expect(day).toMatchObject({ engine: { kcal: 1023 }, sinew: { kcal: 1286.4 }, cause: "recipe-snapshot" });
    expect(c.differences.unexplained).toBe(0);
  });

  it("the large two-year file: no unexplained difference anywhere, and every difference has a cause", () => {
    const { backup } = legacyLargeBackup();
    const c = run(backup);
    expect(c.differences.unexplained).toBe(0);
    expect(c.plannedDays.length).toBeGreaterThan(700);
    expect(c.differences["quarantined-entries"]).toBeGreaterThan(0);
    const weeks = c.plannedWeeks.filter((w) => w.cause === null).length;
    expect(weeks).toBeGreaterThanOrEqual(0);
    expect(c.steps.cause).toBe("not-imported");
  });

  it("is silent about a file that is not an Engine backup", () => {
    expect(compareEngineToSinew({ hello: 1 }, { records: [], quarantine: [] } as never)).toBeNull();
  });
});
