import { describe, expect, it } from "vitest";
import { convertGlucose, createHealthMeasure, dailyMeans, labKey, labSeries, rangePlace, sortHealth, type HealthMeasure, type HealthMeasureInput, type LabPanel, type LabResult } from "./index";
import type { IsoDate } from "./calendar";

const day = (d: string): IsoDate => d as IsoDate;
const make = (input: HealthMeasureInput): HealthMeasure => {
  const made = createHealthMeasure(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const failure = (input: HealthMeasureInput): string => {
  const made = createHealthMeasure(input);
  return made.ok ? "ok" : made.error;
};
const base = { id: "a", day: day("2026-12-01") };
const pressure = { ...base, kind: "pressure", systolic: 121, diastolic: 78 } as const;
const glucose = { ...base, kind: "glucose", value: 91, unit: "mg/dL", moment: "fasting" } as const;
const labs = (results: readonly LabResult[], more: Partial<{ id: string; day: IsoDate }> = {}): HealthMeasureInput => ({ ...base, kind: "labs", results, ...more });

describe("glucose units (SCI-UN-01)", () => {
  it("agrees by two independent roads: the molar mass by atoms, and the 0.0555 printed by the journals", () => {
    // Road 1, by hand: C 12.011 x 6 + H 1.008 x 12 + O 15.999 x 6 = 180.156 g/mol.
    const byAtoms = 12.011 * 6 + 1.008 * 12 + 15.999 * 6;
    // Road 2: «to convert mg/dL to mmol/L, multiply by 0.0555».
    for (const mgdl of [54, 70, 91, 100, 126, 200, 400]) {
      const ours = convertGlucose(mgdl, "mg/dL", "mmol/L");
      expect(ours).toBeCloseTo((mgdl * 10) / byAtoms, 2);
      expect(ours).toBeCloseTo(mgdl * 0.0555, 2);
      // What a person sees (one decimal) is the same by the three.
      expect(ours.toFixed(1)).toBe(((mgdl * 10) / byAtoms).toFixed(1));
    }
    expect(convertGlucose(100, "mg/dL", "mmol/L")).toBeCloseTo(5.550621669626998, 12);
    expect(convertGlucose(5, "mmol/L", "mg/dL")).toBeCloseTo(90.08, 9);
  });
  it("goes there and back, and leaves the same unit untouched", () => {
    for (const v of [10, 87.5, 333]) expect(convertGlucose(convertGlucose(v, "mg/dL", "mmol/L"), "mmol/L", "mg/dL")).toBeCloseTo(v, 9);
    expect(convertGlucose(5.3, "mmol/L", "mmol/L")).toBe(5.3);
  });
});

describe("blood pressure reference ranges, written by the person (SNW-4001)", () => {
  it("keeps the range of each number as typed, drops an empty one and refuses an inverted one", () => {
    const made = make({ ...pressure, systolicRange: { high: 130 }, diastolicRange: { low: 60, high: 80 } });
    expect(made).toMatchObject({ systolicRange: { high: 130 }, diastolicRange: { low: 60, high: 80 } });
    expect(make({ ...pressure, systolicRange: {} })).not.toHaveProperty("systolicRange");
    expect(failure({ ...pressure, diastolicRange: { low: 90, high: 80 } })).toBe("invalid-range");
  });
});

describe("createHealthMeasure", () => {
  it("keeps what was typed, marked as measured, and drops empty texts", () => {
    expect(make({ ...pressure, pulse: 58, time: "07:10", note: "  seduto ", attachment: " " })).toEqual({ ...pressure, pulse: 58, time: "07:10", note: "seduto", provenance: "measured", source: "user" });
    expect(make({ ...glucose, value: 5.1, unit: "mmol/L", range: { low: 3.9 } })).toMatchObject({ value: 5.1, unit: "mmol/L", range: { low: 3.9 } });
    expect(make({ ...glucose, range: {} })).not.toHaveProperty("range");
  });
  it("refuses typing errors", () => {
    expect(failure({ ...pressure, day: day("2026-02-30") })).toBe("invalid-day");
    expect(failure({ ...pressure, time: "24:00" })).toBe("invalid-time");
    expect(failure({ ...pressure, systolic: 1210 })).toBe("invalid-pressure");
    expect(failure({ ...pressure, diastolic: Number.NaN })).toBe("invalid-pressure");
    expect(failure({ ...pressure, systolic: 78, diastolic: 121 })).toBe("diastolic-not-below");
    expect(failure({ ...pressure, pulse: 5 })).toBe("invalid-pulse");
    expect(failure({ ...pressure, note: "x".repeat(501) })).toBe("invalid-note");
    expect(failure({ ...pressure, attachment: "x".repeat(10_001) })).toBe("invalid-attachment");
  });
  it("refuses a glucose typed with the other unit", () => {
    expect(failure({ ...glucose, value: 95, unit: "mmol/L" })).toBe("invalid-glucose");
    expect(failure({ ...glucose, value: 5.2 })).toBe("invalid-glucose");
    expect(failure({ ...glucose, range: { low: 100, high: 70 } })).toBe("invalid-range");
  });
  it("blood tests: names and units are free, the same test twice in a panel is refused", () => {
    expect(make(labs([{ name: " Ferritina  sierica ", value: 88, unit: " ng/mL ", range: { low: 30, high: 400 } }]))).toMatchObject({ results: [{ name: "Ferritina sierica", unit: "ng/mL" }] });
    expect(failure(labs([]))).toBe("no-results");
    expect(failure(labs([{ name: " ", value: 1, unit: "" }]))).toBe("invalid-result-name");
    expect(failure(labs([{ name: "TSH", value: Number.POSITIVE_INFINITY, unit: "" }]))).toBe("invalid-result-value");
    expect(failure(labs([{ name: "TSH", value: 1, unit: "mU/L" }, { name: "tsh", value: 2, unit: "MU/L" }]))).toBe("duplicate-result");
    expect(make(labs([{ name: "Neutrofili", value: 55, unit: "%" }, { name: "Neutrofili", value: 3.1, unit: "10^9/L" }]))).toMatchObject({ results: [{ value: 55 }, { value: 3.1 }] });
    // A base excess is negative and a zero is a real result.
    expect(make(labs([{ name: "Eccesso di basi", value: -1.5, unit: "mmol/L", range: { low: -2, high: 3 } }, { name: "Basofili", value: 0, unit: "%" }]))).toMatchObject({ results: [{ value: -1.5 }, { value: 0 }] });
  });
});

describe("rangePlace: only the range the person typed", () => {
  it("the ends belong to the range, one end is enough, no range is no answer", () => {
    const r = { low: 30, high: 400 };
    expect([29.9, 30, 100, 400, 400.1].map((v) => rangePlace(v, r))).toEqual(["below", "inside", "inside", "inside", "above"]);
    expect(rangePlace(190, { high: 200 })).toBe("inside");
    expect(rangePlace(35, { low: 40 })).toBe("below");
    expect(rangePlace(35, undefined)).toBeNull();
    expect(rangePlace(35, {})).toBeNull();
  });
  it("«< x» and «> x» answer only when every possible value gives the same answer", () => {
    expect(rangePlace(0.5, { high: 5 }, "below")).toBe("inside");
    expect(rangePlace(10, { high: 5 }, "below")).toBeNull();
    expect(rangePlace(0.5, { low: 0.2, high: 5 }, "below")).toBeNull();
    expect(rangePlace(0.5, { low: 1, high: 5 }, "below")).toBe("below");
    expect(rangePlace(90, { low: 60 }, "above")).toBe("inside");
    expect(rangePlace(90, { low: 60, high: 120 }, "above")).toBeNull();
    expect(rangePlace(90, { high: 80 }, "above")).toBe("above");
  });
});

describe("series", () => {
  it("means by day, with how many readings they rest on; absent days stay absent", () => {
    expect(dailyMeans([{ day: day("2026-12-03"), value: 120 }, { day: day("2026-12-01"), value: 130 }, { day: day("2026-12-03"), value: 126 }])).toEqual([
      { day: "2026-12-01", value: 130, readings: 1 },
      { day: "2026-12-03", value: 123, readings: 2 },
    ]);
  });
  it("newest first, untimed after timed", () => {
    const list = [make({ ...pressure, id: "1", time: "08:00" }), make({ ...pressure, id: "2" }), make({ ...pressure, id: "3", time: "21:00" }), make({ ...pressure, id: "4", day: day("2026-12-02") })];
    expect(sortHealth(list).map((m) => m.id)).toEqual(["4", "3", "1", "2"]);
  });
  it("follows a test over the panels whatever the case and accents, and never mixes units", () => {
    expect(labKey("Creatininà ", "mg/dL")).toBe(labKey("creatinina", "MG/DL"));
    const panels = [
      make(labs([{ name: "Creatinina", value: 1, unit: "mg/dL" }], { id: "new", day: day("2026-11-01") })),
      make(labs([{ name: "creatinina", value: 0.9, unit: "mg/dL" }, { name: "Creatinina", value: 80, unit: "umol/L" }], { id: "old", day: day("2026-05-01") })),
    ] as LabPanel[];
    const series = labSeries(panels);
    expect(series.map((s) => [s.name, s.unit, s.points.map((p) => p.result.value)])).toEqual([["Creatinina", "mg/dL", [0.9, 1]], ["Creatinina", "umol/L", [80]]]);
  });
});
