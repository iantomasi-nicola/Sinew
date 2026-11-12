import { planLegacyImport, type LegacyApplySummary } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { FAKE_KEY, MARKER, syntheticBackup } from "../../test-support/legacy-backup";
import { areaOf, buildReport, reasonCode, ReportSchema, reportText } from "./report";

const plan = () => {
  const planned = planLegacyImport(syntheticBackup());
  if (!planned.ok) throw new Error("the synthetic backup must be readable");
  return planned.value;
};

describe("reasonCode", () => {
  it("turns the importer's free text into a stable code, whatever values the text carries", () => {
    expect(reasonCode("servings: 1.5 is not a whole number of portions")).toBe("portions-not-whole");
    expect(reasonCode("servings: 2.5 is not a whole number of portions")).toBe("portions-not-whole");
    expect(reasonCode("quick add (calories only, no food): Sinew has no off-plan entry yet")).toBe("quick-add");
    expect(reasonCode('weight without a known origin (weightSrc "x")')).toBe("weight-origin");
    expect(reasonCode("profile, targets and preferences: no Sinew collection yet")).toBe("no-collection");
    expect(reasonCode("sleep estimate: removed by decision (G3, 27/10)")).toBe("decision");
  });

  it("never lets unknown text through: it becomes «other»", () => {
    expect(reasonCode(`something new about ${MARKER} rice`)).toBe("other");
  });
});

describe("areaOf", () => {
  it("keeps only the known first segment of a legacy path and hides ids and names", () => {
    expect(areaOf("days/2026-10-01/dinner/it-3")).toBe("days");
    expect(areaOf("logm/2026-10/2026-10-02#weight")).toBe("logm");
    expect(areaOf("settings.sleep")).toBe("settings");
    expect(areaOf(`${MARKER}-unknown-part/1`)).toBe("other");
  });
});

describe("buildReport", () => {
  const summary: LegacyApplySummary = {
    dryRun: false,
    created: 7,
    updated: 1,
    unchanged: 2,
    keptSinew: 1,
    conflicts: [{ collection: "foods", id: "x", legacyPath: `foods/${MARKER}`, reason: "edited-in-sinew", incoming: { name: MARKER } }],
    quarantined: 4,
    released: 0,
    orphans: [{ collection: "foods", id: "y", legacyPath: `foods/${MARKER}-old` }],
  };

  it("counts what the plan holds, grouped by area and code, with the numbers worked out by hand for the synthetic file", () => {
    const report = buildReport(plan(), summary, new Date("2026-10-28T10:00:00Z"));
    expect(report.generatedOn).toBe("2026-10-28");
    expect(report.source).toEqual({ app: "Engine", version: 3 });
    expect(report.counts).toMatchObject({ foods: 2, recipes: 1, plan_items: 3, meal_log: 1, stock_movements: 1, weigh_ins: 1, goals: 1 });
    // Quarantined by hand: half recipe, quick add, weight without origin, settings.
    expect(report.quarantine.total).toBe(4);
    expect(report.quarantine.groups).toEqual(
      expect.arrayContaining([
        { area: "recipes", code: "portions-not-whole", count: 1 },
        { area: "days", code: "quick-add", count: 1 },
        { area: "logm", code: "weight-origin", count: 1 },
        { area: "settings", code: "settings-other", count: 1 },
      ]),
    );
    expect(report.discarded).toEqual({ total: 1, groups: [{ area: "settings", code: "decision", count: 1 }] });
    expect(report.warnings.groups).toEqual([{ area: "settings", code: "api-keys", count: 1 }]);
    expect(report.apply).toEqual({ created: 7, updated: 1, unchanged: 2, keptSinew: 1, conflicts: 1, quarantined: 4, orphans: 1 });
  });

  it("keeps counts for parity checks that are counts, and only the verdict for sums of health data", () => {
    const report = buildReport(plan(), null, new Date("2026-10-28T10:00:00Z"));
    const byCode = new Map(report.parity.map((p) => [p.code, p]));
    expect(byCode.get("foods-visible-in-the-old-engine-imported")).toEqual({ code: "foods-visible-in-the-old-engine-imported", matches: true, legacy: 2, imported: 2 });
    const sum = byCode.get("weigh-ins-sum-of-kg");
    expect(sum).toEqual({ code: "weigh-ins-sum-of-kg", matches: false });
    expect(report.dayParity).toEqual({ days: 1, quarantinedEntries: 1 });
    expect(report.apply).toBeNull();
  });

  it("holds no name, id, date of the data, value or key from the backup, and is valid for its schema", () => {
    const report = buildReport(plan(), summary, new Date("2026-10-28T10:00:00Z"));
    const text = reportText(report);
    expect(ReportSchema.safeParse(JSON.parse(text)).success).toBe(true);
    for (const leak of [MARKER, FAKE_KEY, "t-rice", "t-chicken", "2026-10-01", "2026-10-02", "80.4", "80.1", "pizza", "i0"]) {
      expect(text).not.toContain(leak);
    }
  });

  it("is the same text for the same plan (nothing random)", () => {
    const at = new Date("2026-10-28T10:00:00Z");
    expect(reportText(buildReport(plan(), null, at))).toBe(reportText(buildReport(plan(), null, at)));
  });

  it("counts the families (records, quarantine, decisions, not-data) and the photos, with counts only", () => {
    const withPhotos = planLegacyImport({ ...syntheticBackup(), photos: { "2026-10-01_front": "data:image/png;base64,AQID", "bad": "x" } });
    if (!withPhotos.ok) throw new Error("readable");
    const report = buildReport(withPhotos.value, null, new Date("2026-10-28T10:00:00Z"), { photos: { created: 1, already: 0, deleted: 0, failed: [] }, interrupted: true });
    expect(report.families.find((f) => f.area === "photos")).toEqual({ area: "photos", imported: 1, quarantined: 1, discarded: 0, skipped: 0 });
    expect(report.families.find((f) => f.area === "foods")?.imported).toBe(2);
    expect(report.photos).toEqual({ found: 1, created: 1, already: 0, deleted: 0, failed: 0 });
    expect(report.interrupted).toBe(true);
    const text = reportText(report);
    expect(ReportSchema.safeParse(JSON.parse(text)).success).toBe(true);
    expect(text).not.toContain("AQID");
    expect(text).not.toContain("2026-10-01_front");
  });

  it("reads a supplement or a tick that cannot be read as its own reason", () => {
    for (const text of ["supplement: invalid-times", "supplement tick of a supplement that is not in the list (deleted or not readable in the old Engine)", "supplement with a stock that is not a number of doses (0 or more)", "supplements: not a list"]) expect(reasonCode(text)).toBe("supplement");
  });

  it("reads a progress photo listed without its image as its own reason", () => {
    expect(reasonCode("progress photo whose image is not in the file (the backup was exported without «Include progress photos»): the importer does not read the old Supabase")).toBe("photo-missing");
  });
});
