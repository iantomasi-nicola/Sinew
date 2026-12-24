import { createPersonalRecord, isIsoDate, type PersonalRecord, type RecordKind, type RecordUnit } from "@sinew/domain";
import { criticalSpeed } from "@sinew/science";
import { describe, expect, it } from "vitest";
import { distanceOf, EFFORTS_MAX_SPAN_DAYS, effortsOf, effortsSpanDays, UNIT_OF } from "./records";

const rec = (id: string, kind: RecordKind, subject: string, value: number, dayText = "2026-10-01"): PersonalRecord => {
  if (!isIsoDate(dayText)) throw new Error("day");
  const made = createPersonalRecord({ id, kind, subject, value, unit: UNIT_OF[kind], day: dayText });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};

describe("the distance a subject names", () => {
  it.each([
    ["5 km", 5000],
    ["5km", 5000],
    ["400 m", 400],
    ["400m", 400],
    ["1,5 km", 1500],
    ["10K", 10000],
    ["800 MTR", 800],
  ])("%s is %d m", (subject, meters) => {
    expect(distanceOf(subject)).toBe(meters);
  });

  it.each(["5", "half marathon", "0 km", "-3 km", "km", "", "5 miles", "1.2.3 km"])("does not guess a distance from «%s»", (subject) => {
    expect(distanceOf(subject)).toBeNull();
  });
});

describe("the unit of each kind of record", () => {
  it("is accepted by the domain for every kind (a wrong table would be refused by the factory)", () => {
    const units: Record<RecordKind, RecordUnit> = { "max-reps": "reps", "max-load": "kg", "best-time": "s", "longest-hold": "s", "max-distance": "m" };
    expect(UNIT_OF).toEqual(units);
  });
});

describe("the efforts of the critical speed", () => {
  const records = [
    rec("1", "best-time", "400 m", 75),
    rec("2", "best-time", "800 m", 165),
    rec("3", "best-time", "5 km", 1300, "2026-08-01"),
    rec("4", "best-time", "5 km", 1200, "2026-09-01"),
    rec("5", "best-time", "Parkrun", 1500),
    rec("6", "max-reps", "Pull-up", 12),
    rec("7", "longest-hold", "30 m", 40),
  ];

  it("takes the best time of each subject that names a distance, and nothing else", () => {
    const efforts = effortsOf(records);
    expect(efforts.map((e) => [e.subject, e.effort.distanceM, e.effort.timeS])).toEqual([
      ["400 m", 400, 75],
      ["5 km", 5000, 1200],
      ["800 m", 800, 165],
    ]);
  });

  it("gives the critical speed of the registry's vector (75 s / 400 m, 165 s / 800 m, 1200 s / 5000 m): 4.0759931 m/s and D' 110.19 m", () => {
    const fit = criticalSpeed(effortsOf(records).map((e) => e.effort));
    expect(fit.status).toBe("ok");
    if (fit.status !== "ok") return;
    expect(fit.value.criticalSpeed.value).toBeCloseTo(4.0759931, 6);
    expect(fit.value.dPrime.value).toBeCloseTo(110.19, 2);
    expect(fit.value.criticalSpeed.provenance).toBe("derived");
    // 1000 / 4.0759931 = 245.34 s per km = 4:05.
    expect(1000 / fit.value.criticalSpeed.value).toBeCloseTo(245.34, 1);
  });

  it("leaves out the distances the model was not verified on (under 400 m, over 5 km): the result does not change", () => {
    const more = [...records, rec("8", "best-time", "21,0975 km", 5700), rec("9", "best-time", "10 km", 2520), rec("10", "best-time", "100 m", 13)];
    expect(effortsOf(more)).toEqual(effortsOf(records));
  });

  it("counts a distance once even when it was written in two ways, with its fastest time", () => {
    const efforts = effortsOf([rec("1", "best-time", "5 km", 1300), rec("2", "best-time", "5000 m", 1200), rec("3", "best-time", "400 m", 75)]);
    expect(efforts.map((e) => [e.effort.distanceM, e.effort.timeS]).sort()).toEqual([[400, 75], [5000, 1200]].sort());
  });

  it("measures the days between the oldest and the newest effort (16 weeks at most in the source)", () => {
    expect(EFFORTS_MAX_SPAN_DAYS).toBe(112);
    // 1 September to 1 October: 30 days.
    expect(effortsSpanDays(effortsOf(records))).toBe(30);
    expect(effortsSpanDays([])).toBe(0);
  });

  it("with fewer than three distances there is nothing to fit", () => {
    expect(effortsOf(records.slice(0, 2))).toHaveLength(2);
  });
});
