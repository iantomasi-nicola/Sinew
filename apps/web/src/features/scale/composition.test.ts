import { createScaleMeasurement, type IsoDate, type ScaleMeasurement, type ScaleMeasurementInput } from "@sinew/domain";
import { REFERENCE_SOURCES } from "@sinew/data";
import { REFERENCE_SOURCES as SCIENCE_SOURCES } from "@sinew/science";
import { describe, expect, it } from "vitest";
import type { ProfileRead } from "../progress/profile";
import { compositionTrend, compositionView, ESTIMATE_WINDOW_DAYS, latestWindow, referenceWindow } from "./composition";

/* Synthetic profile and mornings: no data of a real person. */

const PROFILE: ProfileRead = { status: "ok", profile: { sex: "male", birthDate: "1996-05-01" as IsoDate, heightCm: 178 } };
const ON = { status: "ok", settings: { estimateEnabled: true, references: [] } } as const;

let next = 0;
function m(day: string, patch: Partial<ScaleMeasurementInput> = {}): ScaleMeasurement {
  next += 1;
  const made = createScaleMeasurement({ id: `m${next}`, day: day as IsoDate, minuteOfDay: 420, weightKg: 72, impedance50kHzOhm: 500, impedance250kHzOhm: 420, standard: true, ...patch });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

describe("which mornings count", () => {
  it("only in-protocol ones with the 50 kHz impedance, the week ending on the latest, newest first", () => {
    const list = [
      m("2026-11-01"),
      m("2026-11-03"),
      m("2026-11-04"),
      m("2026-11-09", { standard: false, nonStandardReason: "after-training" }),
      m("2026-11-08", { impedance50kHzOhm: undefined }),
      m("2026-11-10"),
      m("2026-11-10", { minuteOfDay: 480 }),
    ];
    const window = latestWindow(list);
    expect(window.map((x) => [x.day, x.minuteOfDay])).toEqual([["2026-11-10", 480], ["2026-11-10", 420], ["2026-11-04", 420]]);
    expect(ESTIMATE_WINDOW_DAYS).toBe(7);
  });

  it("around an external reference: at most 3 days away, closest first", () => {
    const list = [m("2026-10-05"), m("2026-10-09"), m("2026-10-13"), m("2026-10-14")];
    expect(referenceWindow(list, "2026-10-10" as IsoDate).map((x) => x.day)).toEqual(["2026-10-09", "2026-10-13"]);
  });
});

describe("compositionView", () => {
  const week = [m("2026-11-08", { weightKg: 71.6, impedance50kHzOhm: 510 }), m("2026-11-09", { weightKg: 72.4, impedance50kHzOhm: 490 }), m("2026-11-10")];

  it("is off without the record, with the switch off or with an invalid record (never guessed on)", () => {
    expect(compositionView(week, { status: "missing" }, PROFILE)).toEqual({ kind: "off" });
    expect(compositionView(week, { status: "ok", settings: { estimateEnabled: false, references: [] } }, PROFILE)).toEqual({ kind: "off" });
    expect(compositionView(week, { status: "invalid", reason: "x" }, PROFILE)).toEqual({ kind: "off" });
  });

  it("asks for the profile, then for an in-protocol morning", () => {
    expect(compositionView(week, ON, { status: "missing" })).toEqual({ kind: "needs-profile" });
    expect(compositionView([m("2026-11-10", { standard: false })], ON, PROFILE)).toEqual({ kind: "no-data" });
  });

  it("averages the week and gives the range between the equations (registry vector at the means: 72 kg, 500 ohm, 30 y)", () => {
    const view = compositionView(week, ON, PROFILE);
    if (view.kind !== "ready") throw new Error(view.kind);
    expect(view.from).toBe("2026-11-08");
    expect(view.to).toBe("2026-11-10");
    expect(view.estimate.n).toBe(3);
    expect(view.estimate.ffm.uncertainty).toEqual({ kind: "range", low: expect.closeTo(56.81632, 6) as number, high: expect.closeTo(61.722336, 6) as number });
    expect(view.references).toEqual({ items: [], calibration: null });
  });

  const ref = (id: number, day: string, bodyFatPercent: number, source: "dxa" | "skinfold" | "xiaomi_app" | "other") => ({ id: `r${id}`, day: day as IsoDate, bodyFatPercent, source });
  const withRefs = (...references: ReturnType<typeof ref>[]) => ({ status: "ok", settings: { estimateEnabled: true, references } }) as const;
  const ready = (view: ReturnType<typeof compositionView>) => {
    if (view.kind !== "ready") throw new Error(view.kind);
    return view.references;
  };

  it("compares a reference with the mornings around it: on the same days the corrected value IS the reference", () => {
    const r = ready(compositionView(week, withRefs(ref(1, "2026-11-09", 15, "dxa")), PROFILE));
    expect(r.items.map((i) => i.status)).toEqual(["used"]);
    expect(r.calibration?.basis).toBe("criterion");
    expect(r.calibration?.calibrated.uncertainty).toEqual({ kind: "range", low: expect.closeTo(15, 9) as number, high: expect.closeTo(15, 9) as number });
  });

  it("says a reference has no mornings to compare with, and keeps it listed", () => {
    const r = ready(compositionView(week, withRefs(ref(1, "2026-09-01", 15, "dxa")), PROFILE));
    expect(r.items.map((i) => i.status)).toEqual(["no-mornings"]);
    expect(r.calibration).toBeNull();
  });

  it("lists newest first; DXA outranks the Xiaomi app; a reference past 90 days is older", () => {
    const old = [m("2026-06-01"), m("2026-06-02")];
    const r = ready(compositionView([...old, ...week], withRefs(ref(1, "2026-06-01", 15, "dxa"), ref(2, "2026-11-09", 12, "xiaomi_app"), ref(3, "2026-11-08", 15, "skinfold")), PROFILE));
    expect(r.items.map((i) => [i.reference.id, i.status])).toEqual([["r2", "outranked"], ["r3", "used"], ["r1", "older"]]);
    expect(r.calibration?.basis).toBe("criterion");
  });

  it("with only the Xiaomi app it aligns, and says so", () => {
    const r = ready(compositionView(week, withRefs(ref(1, "2026-11-09", 12, "xiaomi_app")), PROFILE));
    expect(r.calibration?.basis).toBe("xiaomi");
  });

  it("the source list of the stored settings and of the science package are the same", () => {
    expect([...REFERENCE_SOURCES]).toEqual([...SCIENCE_SOURCES]);
  });

  it("a person under 16 is refused by the comparison equation, with its issue (no number)", () => {
    const young: ProfileRead = { status: "ok", profile: { sex: "male", birthDate: "2015-01-01" as IsoDate, heightCm: 160 } };
    const view = compositionView(week, ON, young);
    expect(view.kind).toBe("refused");
  });
});

describe("compositionTrend (SNW-1242)", () => {
  // A morning every day for 3 weeks: the weight drifts down 0.1 kg a day at a fixed impedance, so the estimate falls week after week.
  const mornings = Array.from({ length: 21 }, (_, i) => m(`2026-11-${String(i + 1).padStart(2, "0")}`, { weightKg: 74 - 0.1 * i }));

  it("gives one point per week ending on the latest in-protocol morning, oldest first, each with its range", () => {
    const t = compositionTrend(mornings, ON, PROFILE, 8);
    if (t.kind !== "ready") throw new Error(t.kind);
    expect(t.points.map((p) => p.end)).toEqual(["2026-11-07", "2026-11-14", "2026-11-21"]);
    for (const p of t.points) {
      expect(p.n).toBe(7);
      expect(p.low).toBeLessThanOrEqual(p.bodyFat);
      expect(p.high).toBeGreaterThanOrEqual(p.bodyFat);
    }
    // Same estimate as the card for the last week: one function, no parallel logic.
    const view = compositionView(mornings, ON, PROFILE);
    if (view.kind !== "ready") throw new Error(view.kind);
    expect(t.points[2]?.bodyFat).toBeCloseTo(view.estimate.bodyFat.value, 9);
  });

  it("leaves out of-protocol mornings and skips a week with none (a gap, not a zero)", () => {
    const outside = mornings.slice(14, 21).map((x) => ({ ...x, standard: false as const, nonStandardReason: "after-training" as const }));
    const list = [...mornings.slice(0, 7), ...outside, m("2026-11-22")];
    const t = compositionTrend(list, ON, PROFILE, 8);
    if (t.kind !== "ready") throw new Error(t.kind);
    // Weeks end on Nov 22, 15, 8 and 1: Nov 15 has only out-of-protocol mornings, so it has no point; Nov 22 counts its one morning.
    expect(t.points.map((p) => [p.end, p.n])).toEqual([["2026-11-01", 1], ["2026-11-08", 6], ["2026-11-22", 1]]);
  });

  it("is off with the switch off, asks for the profile, and has no points without a morning", () => {
    expect(compositionTrend(mornings, { status: "missing" }, PROFILE, 8)).toEqual({ kind: "off" });
    expect(compositionTrend(mornings, ON, { status: "missing" }, 8)).toEqual({ kind: "needs-profile" });
    expect(compositionTrend([], ON, PROFILE, 8)).toEqual({ kind: "no-data" });
  });
});
