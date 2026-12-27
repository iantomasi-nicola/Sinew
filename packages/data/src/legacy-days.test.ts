import { describe, expect, it } from "vitest";
import { sorenessIdFor } from "./lifestyle-records";
import { compareEngineToSinew } from "./legacy-compare";
import { planLegacyImport } from "./legacy-import";

const backup = (days: Record<string, unknown>) => ({ app: "Engine", version: 3, exported: "2026-10-12T08:00:00.000Z", logm: { "2026-10": { month: "2026-10", days } } });
const plan = (raw: unknown) => {
  const p = planLegacyImport(raw);
  if (!p.ok) throw new Error(p.error.reason);
  return p.value;
};
const of = (p: ReturnType<typeof plan>, collection: string) => p.records.filter((r) => r.collection === collection);

describe("daily steps of the Engine log (SNW-3000)", () => {
  it("become a daily_steps record typed by the person (source user), never merged with a device total", () => {
    const p = plan(backup({ "2026-10-05": { steps: 8000 }, "2026-10-06": { steps: 12_345 } }));
    const steps = of(p, "daily_steps");
    expect(steps.map((r) => r.data)).toEqual(expect.arrayContaining([expect.objectContaining({ day: "2026-10-05", steps: 8000, source: "user" })]));
    expect(steps).toHaveLength(2);
    expect(p.quarantine.filter((q) => q.path.endsWith("#log"))).toEqual([]);
  });

  it("zero is «not recorded» (null is not 0), a negative or fractional count waits in quarantine with its reason", () => {
    const p = plan(backup({ "2026-10-05": { steps: 0 }, "2026-10-06": { steps: -5 }, "2026-10-07": { steps: 5000.5 }, "2026-10-08": { steps: "many" } }));
    expect(of(p, "daily_steps")).toEqual([]);
    const reasons = p.quarantine.filter((q) => q.path.endsWith("#steps")).map((q) => q.path.slice(-17));
    expect(reasons.length).toBe(3);
    expect(p.discarded.some((d) => d.path.includes("2026-10-05"))).toBe(true);
  });

  it("the comparison counts them as imported: no difference is left unexplained", () => {
    const raw = backup({ "2026-10-05": { steps: 8000 }, "2026-10-06": { steps: 4000 } });
    const c = compareEngineToSinew(raw, plan(raw));
    expect(c?.steps).toEqual({ label: "steps", engine: 12_000, sinew: 12_000, cause: null });
    expect(c?.differences.unexplained).toBe(0);
  });
});

describe("soreness zones of the Engine journal (SNW-3606)", () => {
  it("the zones with a verified correspondence become one soreness_days record of the day, with the app's id for that day", () => {
    const p = plan(backup({ "2026-10-04": { jr: { d: [["quads", 2], ["quadriceps", 3]] } } }));
    const sore = of(p, "soreness_days");
    expect(sore).toHaveLength(1);
    expect(sore[0]?.id).toBe(sorenessIdFor("2026-10-04"));
    expect(sore[0]?.data).toMatchObject({ day: "2026-10-04", groups: { quadriceps: 3 } });
  });

  it("a zone without a verified correspondence is never guessed: it stays in quarantine, alone, with the other zones imported", () => {
    const p = plan(backup({ "2026-10-04": { jr: { d: [["quads", 1], ["mystery-zone", 2]] } } }));
    expect(of(p, "soreness_days")[0]?.data).toMatchObject({ groups: { quadriceps: 1 } });
    const left = p.quarantine.find((q) => q.path.endsWith("jr.d"));
    expect(left?.payload).toEqual([["mystery-zone", 2]]);
  });

  it("a level outside 1-3 is not converted: that zone waits in quarantine; with nothing mapped there is no record at all", () => {
    const p = plan(backup({ "2026-10-04": { jr: { d: [["quads", 7]] } } }));
    expect(of(p, "soreness_days")).toEqual([]);
    expect(p.quarantine.find((q) => q.path.endsWith("jr.d"))?.payload).toEqual([["quads", 7]]);
  });
});
