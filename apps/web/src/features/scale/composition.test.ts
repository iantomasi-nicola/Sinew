import { createScaleMeasurement, type IsoDate, type ScaleMeasurement, type ScaleMeasurementInput } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import type { ProfileRead } from "../progress/profile";
import { compositionView, ESTIMATE_WINDOW_DAYS, latestWindow, referenceWindow } from "./composition";

/* Synthetic profile and mornings: no data of a real person. */

const PROFILE: ProfileRead = { status: "ok", profile: { sex: "male", birthDate: "1996-05-01" as IsoDate, heightCm: 178 } };
const ON = { status: "ok", settings: { estimateEnabled: true } } as const;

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
    expect(compositionView(week, { status: "ok", settings: { estimateEnabled: false } }, PROFILE)).toEqual({ kind: "off" });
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
    expect(view.reference).toBeNull();
  });

  it("compares with an external reference on the mornings around it, or says there are none", () => {
    const withRef = (day: string) => ({ status: "ok", settings: { estimateEnabled: true, reference: { day: day as IsoDate, bodyFatPercent: 15, method: "dxa" as const } } }) as const;
    const compared = compositionView(week, withRef("2026-11-09"), PROFILE);
    if (compared.kind !== "ready" || compared.reference?.kind !== "compared") throw new Error("expected a comparison");
    expect(compared.reference.n).toBe(3);
    expect(compared.reference.comparison.calibrated.uncertainty).toEqual({ kind: "range", low: expect.closeTo(15, 9) as number, high: expect.closeTo(15, 9) as number });
    const far = compositionView(week, withRef("2026-09-01"), PROFILE);
    expect(far.kind === "ready" && far.reference?.kind).toBe("no-mornings");
  });

  it("a person under 16 is refused by the comparison equation, with its issue (no number)", () => {
    const young: ProfileRead = { status: "ok", profile: { sex: "male", birthDate: "2015-01-01" as IsoDate, heightCm: 160 } };
    const view = compositionView(week, ON, young);
    expect(view.kind).toBe("refused");
  });
});
