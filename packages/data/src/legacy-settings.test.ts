import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { planLegacyImport, type LegacyImportOptions, type LegacyImportPlan } from "./legacy-import";
import { DEFAULT_TARGET_TOLERANCE_PERCENT, legacyTargetCandidates, MAX_TARGET_TOLERANCE_PERCENT, targetsDataOf, toleranceOf, type LegacyTargetCandidate } from "./legacy-settings";
import { nutritionTargetsFromData, NUTRITION_TARGET_LIMIT, NUTRITION_TARGETS_ID } from "./nutrition-targets-records";
import { FAKE_KEY, legacyBackup } from "./test-support/legacy-fixture";

/** SYNTHETIC settings in the shape of the old `defaultSettings(70, "maintain")`: made up, no real backup. */
function settings70(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: 1,
    weight: 70,
    goal: "maintain",
    types: [
      { id: "rest", name: "Rest", color: "faint", p: 126, c: 175, f: 70 },
      { id: "strength", name: "Strength", color: "pro", p: 140, c: 280, f: 63 },
      { id: "endurance", name: "Endurance", color: "fat", p: 112, c: 420, f: 63 },
      { id: "hybrid", name: "Hybrid", color: "carb", p: 126, c: 350, f: 63 },
    ],
    intensity: [{ name: "Easy", pct: -8 }, { name: "Moderate", pct: 0 }, { name: "Hard", pct: 10 }, { name: "Max", pct: 20 }],
    carbShare: 80,
    schedule: { mon: { t: "strength", i: 1 }, tue: { t: "endurance", i: 1 }, wed: { t: "rest", i: 1 }, thu: { t: "strength", i: 2 }, fri: { t: "hybrid", i: 1 }, sat: { t: "endurance", i: 2 }, sun: { t: "rest", i: 1 } },
    meals: [{ id: "lunch", name: "Lunch", on: true, share: 40, kind: "m" }],
    diet: { vegetarian: false, vegan: false },
    avoid: ["fish"],
    cuisines: ["Italian"],
    variety: 2,
    step: 5,
    onboarded: true,
    ...extra,
  };
}
const backupWith = (settings: unknown): Record<string, unknown> => ({ app: "Engine", version: 3, exported: "2026-10-05T08:00:00.000Z", settings });
const plan = (raw: unknown, options: LegacyImportOptions = {}): LegacyImportPlan => {
  const p = planLegacyImport(raw, options);
  if (!p.ok) throw new Error(p.error.reason);
  return p.value;
};

describe("legacyTargetCandidates: the old Engine's targets, computed two ways", () => {
  it("the week average equals the hand-computed figures (protein 126, kcal 2360, carbs 314, fat 67) and each type is offered at its base", () => {
    const { candidates, smart } = legacyTargetCandidates(settings70());
    expect(smart).toBe(false);
    expect(candidates[0]).toEqual({ id: "week", kind: "week", name: "", kcal: 2360, protein: 126, carbs: 314, fat: 67 });
    expect(candidates.find((c) => c.id === "type:strength")).toEqual({ id: "type:strength", kind: "type", name: "Strength", kcal: 2247, protein: 140, carbs: 280, fat: 63 });
    expect(candidates.map((c) => c.id)).toEqual(["week", "type:rest", "type:strength", "type:endurance", "type:hybrid"]);
  });

  it("a day type of the file that the schedule does not know falls back to the first type, and a missing weekday to the old default", () => {
    const s = settings70({ schedule: { mon: { t: "ghost", i: 1 } } });
    const week = legacyTargetCandidates(s).candidates[0];
    // mon = first type (rest, 1834); the other six days use the old default schedule.
    const expected = (1834 + 2695 + 1834 + 2247 * 1.1 + 2471 + 2695 * 1.1 + 1834) / 7;
    expect(week?.kcal).toBe(Math.round(expected));
  });

  it("neither carbs nor fat go below 0, as in the old Engine (the clamp acts: 88 g protein, 20 g carbs, 23 g fat at -20 %)", () => {
    const s = { types: [{ id: "x", name: "X", p: 88, c: 20, f: 23 }], intensity: [{ pct: -20 }], carbShare: 63, schedule: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, { t: "x", i: 0 }])) };
    // delta = -127.8 kcal: carbs would be 20 - 20.1 -> 0; fat 23 - 127.8 x 0.37 / 9 = 17.75; kcal = 4 x 88 + 0 + 9 x 17.75 = 511.7.
    expect(legacyTargetCandidates(s).candidates[0]).toMatchObject({ id: "week", kcal: 512, protein: 88, carbs: 0, fat: 18 });
  });

  it("smart mode (targets computed day by day) offers nothing, and a file without usable day types offers nothing", () => {
    expect(legacyTargetCandidates({ ...settings70(), fit: { targetMode: "smart" } })).toEqual({ candidates: [], smart: true });
    expect(legacyTargetCandidates({ types: [{ id: "x", p: "abc", c: 1, f: 1 }, { id: "y", p: -1, c: 1, f: 1 }, null] }).candidates).toEqual([]);
    expect(legacyTargetCandidates(undefined).candidates).toEqual([]);
  });

  it("property: the week's kcal is the mean of base x (1 + level %) (a second way to the same figure) and every figure fits a record", () => {
    const type = fc.record({ p: fc.integer({ min: 20, max: 60 }), c: fc.integer({ min: 300, max: 700 }), f: fc.integer({ min: 120, max: 200 }) });
    const level = fc.integer({ min: -20, max: 40 });
    fc.assert(
      fc.property(fc.array(type, { minLength: 1, maxLength: 4 }), fc.array(level, { minLength: 1, maxLength: 4 }), fc.array(fc.nat(), { minLength: 7, maxLength: 7 }), fc.array(fc.nat(), { minLength: 7, maxLength: 7 }), fc.integer({ min: 0, max: 100 }), (types, levels, typePick, levelPick, carbShare) => {
        const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
        const s = {
          types: types.map((t, i) => ({ id: `t${i}`, name: `T${i}`, ...t })),
          intensity: levels.map((pct) => ({ pct })),
          carbShare,
          schedule: Object.fromEntries(days.map((d, k) => [d, { t: `t${(typePick[k] ?? 0) % types.length}`, i: (levelPick[k] ?? 0) % levels.length }])),
        };
        const week = legacyTargetCandidates(s).candidates.find((c) => c.id === "week");
        const independent =
          days.reduce((sum, _d, k) => {
            const ty = types[(typePick[k] ?? 0) % types.length];
            const pct = levels[(levelPick[k] ?? 0) % levels.length] ?? 0;
            return sum + (4 * (ty?.p ?? 0) + 4 * (ty?.c ?? 0) + 9 * (ty?.f ?? 0)) * (1 + pct / 100);
          }, 0) / 7;
        // The generators keep carbs and fat well above what a level of -20 % can take away, so the old Engine's clamp at 0 never acts here: both ways agree.
        // The tolerance is the rounding of the figure itself, nothing more.
        expect(week).toBeDefined();
        expect(Math.abs((week?.kcal ?? 0) - independent)).toBeLessThanOrEqual(0.5 + 1e-9);
        for (const c of legacyTargetCandidates(s).candidates) {
          expect(nutritionTargetsFromData(targetsDataOf(c)).ok).toBe(true);
          expect(c.kcal).toBeLessThanOrEqual(NUTRITION_TARGET_LIMIT);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("property: hostile settings never throw and every candidate can be written", () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), fc.anything(), (types, schedule, intensity) => {
        for (const s of [{ types, schedule, intensity }, { types: [{ id: "a", p: types, c: schedule, f: intensity }] }, types]) {
          for (const c of legacyTargetCandidates(s).candidates) expect(nutritionTargetsFromData(targetsDataOf(c)).ok).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe("targetsDataOf: the tolerance on the point value of Engine (SNW-946, decision (a))", () => {
  const candidate = (kcal: number, protein: number, carbs: number, fat: number): LegacyTargetCandidate => ({ id: "week", kind: "week", name: "", kcal, protein, carbs, fat });
  const limitsOf = (c: LegacyTargetCandidate, tolerance?: number) => {
    const r = nutritionTargetsFromData(targetsDataOf(c, tolerance));
    if (!r.ok) throw new Error(r.error);
    return r.value.limits;
  };

  it("property: the minimum is Engine's value untouched, the maximum is the value + tolerance rounded half up (never above the record limit), and a record can always be written", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: NUTRITION_TARGET_LIMIT }), fc.integer({ min: 0, max: 800 }), fc.integer({ min: 0, max: 800 }), fc.integer({ min: 0, max: 300 }), fc.integer({ min: 0, max: MAX_TARGET_TOLERANCE_PERCENT }), (kcal, p, c, f, tol) => {
        const limits = limitsOf(candidate(kcal, p, c, f), tol);
        for (const [key, value] of [["kcal", kcal], ["protein", p], ["carbs", c], ["fat", f]] as const) {
          const range = limits[key];
          if (value === 0) {
            expect(range).toBeUndefined(); // 0 is no limit: null is not 0
            continue;
          }
          expect(range?.min).toBe(value);
          // second way to the same figure: integer arithmetic on hundredths instead of a multiplication by 1 + tol / 100
          const expected = Math.min(NUTRITION_TARGET_LIMIT, Math.floor((value * (100 + tol) + 50) / 100));
          expect(range?.max).toBe(Math.max(value, expected));
          if (tol === 0) expect(range?.max).toBe(value);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("toleranceOf: the default when absent or not a number, clamped to 0..MAX", () => {
    expect(toleranceOf(undefined)).toBe(DEFAULT_TARGET_TOLERANCE_PERCENT);
    expect(toleranceOf(Number.NaN)).toBe(DEFAULT_TARGET_TOLERANCE_PERCENT);
    expect(toleranceOf(Number.POSITIVE_INFINITY)).toBe(DEFAULT_TARGET_TOLERANCE_PERCENT);
    expect(toleranceOf(-1)).toBe(0);
    expect(toleranceOf(7.5)).toBe(7.5);
    expect(toleranceOf(1000)).toBe(MAX_TARGET_TOLERANCE_PERCENT);
  });
});

describe("planLegacyImport: settings, never in silence", () => {
  it("without a choice nothing is imported and the table is kept, saying that none was chosen", () => {
    const p = plan(backupWith(settings70()));
    expect(p.records.find((r) => r.collection === "nutrition_targets")).toBeUndefined();
    expect(p.settings.chosen).toBeNull();
    expect(p.settings.candidates.length).toBe(5);
    expect(p.quarantine.find((q) => q.path === "settings#targets")?.reason).toContain("none was chosen");
  });

  it("the chosen candidate becomes the one nutrition_targets record: minimum = Engine's value, maximum +5 % by default, kcal declared", () => {
    const p = plan(backupWith(settings70()), { targets: "week" });
    const record = p.records.find((r) => r.collection === "nutrition_targets");
    expect(record?.id).toBe(NUTRITION_TARGETS_ID);
    expect(record?.legacyPath).toBe("settings/targets");
    const read = nutritionTargetsFromData(record?.data);
    expect(read.ok && read.value).toEqual({
      // 2360 x 1.05 = 2478, 126 x 1.05 = 132.3, 314 x 1.05 = 329.7, 67 x 1.05 = 70.35, each rounded to the whole unit
      limits: { kcal: { min: 2360, max: 2478 }, protein: { min: 126, max: 132 }, carbs: { min: 314, max: 330 }, fat: { min: 67, max: 70 } },
      kcalSource: "declared",
    });
    expect(p.settings.chosen).toBe("week");
    expect(p.settings.tolerancePercent).toBe(5);
    expect(p.quarantine.find((q) => q.path === "settings#targets")?.reason).toContain("chosen in the preview");
    expect(p.counts.nutrition_targets).toBe(1);
  });

  it("a tolerance of 0 writes the point value (min = max), 10 writes +10 %, and a nonsense tolerance falls back to the default or is clamped", () => {
    const at = (targetTolerancePercent: number) => nutritionTargetsFromData(plan(backupWith(settings70()), { targets: "week", targetTolerancePercent }).records.find((r) => r.collection === "nutrition_targets")?.data);
    const point = at(0);
    expect(point.ok && point.value.limits).toEqual({ kcal: { min: 2360, max: 2360 }, protein: { min: 126, max: 126 }, carbs: { min: 314, max: 314 }, fat: { min: 67, max: 67 } });
    const ten = at(10);
    expect(ten.ok && ten.value.limits.kcal).toEqual({ min: 2360, max: 2596 });
    const wild = at(900);
    expect(wild.ok && wild.value.limits.kcal).toEqual({ min: 2360, max: Math.round(2360 * (1 + MAX_TARGET_TOLERANCE_PERCENT / 100)) });
    const notANumber = at(Number.NaN);
    expect(notANumber.ok && notANumber.value.limits.kcal).toEqual({ min: 2360, max: 2478 });
    expect(plan(backupWith(settings70()), { targets: "week", targetTolerancePercent: -3 }).settings.tolerancePercent).toBe(0);
  });

  it("a day type can be chosen, 'none' and an unknown choice import nothing (the unknown one warns)", () => {
    expect(plan(backupWith(settings70()), { targets: "type:rest" }).records.find((r) => r.collection === "nutrition_targets")?.data).toMatchObject({ kcal: { min: 1834, max: 1926 } });
    expect(plan(backupWith(settings70()), { targets: "none" }).counts.nutrition_targets).toBe(0);
    const unknown = plan(backupWith(settings70()), { targets: "type:ghost" });
    expect(unknown.counts.nutrition_targets).toBe(0);
    expect(unknown.warnings.some((w) => w.path === "settings/targets")).toBe(true);
  });

  it("the rest of the settings stays in labelled groups, each with its reason, and no key is in two places", () => {
    const p = plan(backupWith({ ...settings70(), intervals: { athlete: "i0", key: FAKE_KEY } }), { targets: "week" });
    const groups = p.quarantine.filter((q) => q.path.startsWith("settings#")).map((q) => q.path);
    expect(groups).toEqual(["settings#targets", "settings#meals", "settings#preferences", "settings#other"]);
    expect(JSON.stringify(p.quarantine)).not.toContain(FAKE_KEY);
    expect(p.quarantine.find((q) => q.path === "settings#preferences")?.payload).toEqual({ diet: { vegetarian: false, vegan: false }, avoid: ["fish"], cuisines: ["Italian"], variety: 2, step: 5 });
    expect(p.quarantine.find((q) => q.path === "settings#meals")?.reason).toContain("meal slots");
    expect(p.quarantine.find((q) => q.path === "settings#other")?.payload).toEqual({ onboarded: true, v: 1, intervals: { athlete: "i0" } });
  });

  it("the fixture backup (no day types) offers nothing and keeps its settings in a group", () => {
    const p = plan(legacyBackup());
    expect(p.settings).toEqual({ candidates: [], chosen: null, smart: false, tolerancePercent: 5 });
    expect(p.quarantine.some((q) => q.path === "settings#other")).toBe(true);
  });

  it("is deterministic", () => {
    expect(plan(backupWith(settings70()), { targets: "week" })).toEqual(plan(backupWith(settings70()), { targets: "week" }));
  });
});
