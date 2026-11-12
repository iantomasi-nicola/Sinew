import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { planLegacyImport, type LegacyImportPlan } from "./legacy-import";
import { legacyRecordId } from "./legacy-ids";
import { supplementFromData, supplementIntakeFromData } from "./supplement-records";
import { legacyBackup } from "./test-support/legacy-fixture";

// SYNTHETIC, in the shape verified on the Engine source: settings.supps and logm[month].days[day].supp.
const supps = (): unknown[] => [
  { id: "spaaa1", name: "Creatine", dose: "5 g", times: ["08:00", "~l+"], days: [], stock: 58, withFood: true, on: true, since: "2026-09-01" },
  { id: "spbbb2", name: "Vitamin D", dose: "2000 IU", times: ["~b"], days: [0, 2, 4], stock: null, on: false },
  { id: "spccc3", name: "  ", times: ["08:00"] },
];

function plan(settingsExtra: Record<string, unknown>, days: Record<string, unknown> = {}): LegacyImportPlan {
  const raw = legacyBackup();
  const base = (raw["settings"] ?? {}) as Record<string, unknown>;
  const logm = { ...((raw["logm"] ?? {}) as Record<string, unknown>), "2026-10": { days } };
  const planned = planLegacyImport({ ...raw, settings: { ...base, ...settingsExtra }, logm });
  if (!planned.ok) throw new Error(planned.error.reason);
  return planned.value;
}
const records = (p: LegacyImportPlan, collection: string) => p.records.filter((r) => r.collection === collection);

describe("supplements of the old Engine (format verified on its source)", () => {
  it("maps settings.supps to supplements: tokens, days (0 = Monday), stock, pause, start day; a nameless entry is skipped", () => {
    const p = plan({ supps: supps() });
    const read = records(p, "supplements").map((r) => supplementFromData(r.data));
    expect(read.every((x) => x.ok)).toBe(true);
    const [creatine, vitaminD] = read.map((x) => (x.ok ? x.value : null));
    expect(creatine).toMatchObject({ name: "Creatine", dose: "5 g", times: ["08:00", "~l+"], days: [], stock: 58, withFood: true, active: true, since: "2026-09-01" });
    expect(vitaminD).toMatchObject({ name: "Vitamin D", dose: "2000 IU", times: ["~b"], days: [0, 2, 4], withFood: false, active: false });
    expect(vitaminD !== null && "stock" in vitaminD).toBe(false); // null is not 0
    expect(records(p, "supplements").map((r) => r.id)).toContain(legacyRecordId("supplements", "supplements/spaaa1"));
    expect(p.skipped.some((s) => s.path === "settings/supps/2")).toBe(true);
    expect(p.counts.supplements).toBe(2);
  });

  it("a definition without times means a single dose at 08:00, as in Engine", () => {
    const p = plan({ supps: [{ id: "spddd4", name: "Omega 3" }] });
    const made = supplementFromData(records(p, "supplements")[0]?.data);
    expect(made.ok && made.value.times).toEqual(["08:00"]);
  });

  it("maps the ticks of a day to supplement_intakes linked to the definition, keeping `late`", () => {
    const p = plan({ supps: supps() }, { "2026-10-02": { supp: { "spaaa1@08:00": "08:12", "spaaa1@~l+": "late" } } });
    const intakes = records(p, "supplement_intakes").map((r) => supplementIntakeFromData(r.data));
    expect(intakes.every((x) => x.ok)).toBe(true);
    const creatineId = legacyRecordId("supplements", "supplements/spaaa1");
    expect(intakes.map((x) => (x.ok ? [x.value.supplementId, x.value.day, x.value.slot, x.value.takenAt] : null))).toEqual(
      expect.arrayContaining([
        [creatineId, "2026-10-02", "08:00", "08:12"],
        [creatineId, "2026-10-02", "~l+", "late"],
      ]),
    );
    expect(p.counts.supplement_intakes).toBe(2);
  });

  it("supplements and ticks no longer fall into the quarantine groups, and the other settings still do", () => {
    const p = plan({ supps: supps(), mealTimes: { l: "13:30" } }, { "2026-10-02": { supp: { "spaaa1@08:00": "08:12" }, jr: {} } });
    const other = p.quarantine.find((q) => q.path === "settings#other");
    expect(JSON.stringify(other?.payload ?? {})).not.toContain("Creatine");
    expect(JSON.stringify(other?.payload ?? {})).toContain("mealTimes");
    for (const q of p.quarantine.filter((x) => x.path.endsWith("#log"))) expect(q.reason).not.toContain("supp");
  });

  it("quarantines what cannot be read, with the reason and without losing the row", () => {
    const p = plan(
      { supps: [{ id: "spaaa1", name: "Creatine", times: ["08:00"] }, { id: "spaaa1", name: "Again", times: ["08:00"] }, { id: "spe5", name: "Bad time", times: ["25:99"] }, { id: "spf6", name: "Bad stock", times: ["08:00"], stock: -3 }, { name: "No id", times: ["08:00"] }, "junk"] },
      { "2026-10-03": { supp: { "ghost@08:00": "08:00", "spaaa1@noon": "08:00", "spaaa1@08:00": 5, nokey: "08:00" } }, "2026-10-04": { supp: "oops" } },
    );
    const paths = p.quarantine.map((q) => q.path);
    for (const path of ["settings/supps/1", "settings/supps/2", "settings/supps/3", "settings/supps/4", "settings/supps/5", "logm/2026-10/2026-10-04#supp"]) expect(paths, path).toContain(path);
    expect(p.quarantine.filter((q) => q.path.includes("/supp/"))).toHaveLength(4);
    expect(p.counts.supplements).toBe(1);
    expect(p.counts.supplement_intakes).toBe(0);
    expect(p.quarantine.find((q) => q.path.endsWith("/supp/ghost@08:00"))?.reason).toMatch(/not in the list/);
  });

  it("is deterministic and idempotent: the same file gives the same ids", () => {
    const days = { "2026-10-02": { supp: { "spaaa1@08:00": "08:12" } } };
    const a = plan({ supps: supps() }, days);
    const b = plan({ supps: supps() }, days);
    expect(a.records.map((r) => r.id)).toEqual(b.records.map((r) => r.id));
  });

  it("property: hostile settings.supps and supp never throw, and every record can be read back", () => {
    const value: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
      v: fc.oneof(fc.string(), fc.integer(), fc.constant(null), fc.boolean(), fc.array(tie("v"), { maxLength: 3 }), fc.dictionary(fc.constantFrom("id", "name", "times", "days", "stock", "since", "dose", "on", "spaaa1@08:00", "__proto__"), tie("v"), { maxKeys: 5 })),
    })).v;
    fc.assert(
      fc.property(value, value, (a, b) => {
        const planned = planLegacyImport({ ...legacyBackup(), settings: { supps: a }, logm: { "2026-10": { days: { "2026-10-01": { supp: b } } } } });
        expect(planned.ok).toBe(true);
        if (planned.ok) {
          for (const r of planned.value.records.filter((x) => x.collection === "supplements")) expect(supplementFromData(r.data).ok).toBe(true);
          for (const r of planned.value.records.filter((x) => x.collection === "supplement_intakes")) expect(supplementIntakeFromData(r.data).ok).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });
});
