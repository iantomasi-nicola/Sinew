import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import {
  BODY_SITES,
  MAX_CIRCUMFERENCE_CM,
  MAX_MEASUREMENT_NOTE,
  createBodyMeasurement,
  measurementAverage,
  measurementChange,
  measurementChangeBetween,
  measurementSeries,
  type BodyMeasurement,
  type BodySite,
} from "./bodymeasure";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
let n = 0;
const m = (d: string, v: number, site: BodySite = "waist"): BodyMeasurement => value(createBodyMeasurement({ id: `m${(n += 1)}`, day: day(d), site, valueCm: v }));

describe("createBodyMeasurement", () => {
  it("keeps the unit, the origin and the optional note", () => {
    const made = value(createBodyMeasurement({ id: "a", day: day("2026-10-01"), site: "hips", valueCm: 96.5, note: "morning" }));
    expect(made).toEqual({ id: "a", day: "2026-10-01", site: "hips", value: 96.5, unit: "cm", note: "morning", provenance: "measured", source: "user" });
    expect(Object.isFrozen(made)).toBe(true);
    expect("note" in value(createBodyMeasurement({ id: "a", day: day("2026-10-01"), site: "hips", valueCm: 1 }))).toBe(false);
  });

  it("rejects what is not a measurement", () => {
    const base = { id: "a", day: day("2026-10-01"), site: "waist", valueCm: 80 } as const;
    const bad = (patch: Record<string, unknown>) => createBodyMeasurement({ ...base, ...patch } as never);
    expect(bad({ id: " " })).toEqual({ ok: false, error: "invalid-id" });
    expect(bad({ day: "2026-02-30" })).toEqual({ ok: false, error: "invalid-day" });
    expect(bad({ site: "biceps" })).toEqual({ ok: false, error: "invalid-site" });
    for (const v of [0, -1, Number.NaN, Infinity, MAX_CIRCUMFERENCE_CM + 1, "80", null]) expect(bad({ valueCm: v })).toEqual({ ok: false, error: "invalid-value" });
    expect(bad({ note: "x".repeat(MAX_MEASUREMENT_NOTE + 1) })).toEqual({ ok: false, error: "invalid-note" });
    expect(bad({ note: 3 })).toEqual({ ok: false, error: "invalid-note" });
    expect(bad({ valueCm: MAX_CIRCUMFERENCE_CM }).ok).toBe(true);
  });

  it("accepts every site of the closed list", () => {
    for (const site of BODY_SITES) expect(createBodyMeasurement({ id: "a", day: day("2026-10-01"), site, valueCm: 30 }).ok).toBe(true);
    expect(BODY_SITES).toHaveLength(10);
  });
});

describe("measurementSeries", () => {
  it("is ordered by day, only the site asked, and the last one typed wins on a day", () => {
    const list = [m("2026-10-10", 81), m("2026-10-01", 84), m("2026-10-10", 80), m("2026-10-05", 90, "hips"), m("2026-10-05", 82)];
    expect(measurementSeries(list, "waist")).toEqual([
      { day: "2026-10-01", value: 84 },
      { day: "2026-10-05", value: 82 },
      { day: "2026-10-10", value: 80 },
    ]);
    expect(measurementSeries(list, "hips")).toEqual([{ day: "2026-10-05", value: 90 }]);
    expect(measurementSeries(list, "calf")).toEqual([]);
  });

  it("properties: strictly increasing days, one point per day, the last typed wins", () => {
    const arb = fc.array(fc.record({ d: fc.integer({ min: 1, max: 28 }), v: fc.integer({ min: 1, max: 200 }) }), { maxLength: 30 });
    fc.assert(
      fc.property(arb, (rows) => {
        const list = rows.map((r) => m(`2026-10-${String(r.d).padStart(2, "0")}`, r.v));
        const series = measurementSeries(list, "waist");
        for (let i = 1; i < series.length; i += 1) expect(series[i - 1]!.day < series[i]!.day).toBe(true);
        expect(series).toHaveLength(new Set(rows.map((r) => r.d)).size);
        for (const p of series) expect(p.value).toBe([...rows].reverse().find((r) => `2026-10-${String(r.d).padStart(2, "0")}` === p.day)!.v);
      }),
    );
  });
});

describe("measurementChange", () => {
  const series = measurementSeries([m("2026-10-01", 84), m("2026-10-08", 83), m("2026-10-15", 81.5), m("2026-11-01", 80)], "waist");

  it("is last minus first inside the window, ends included", () => {
    expect(value(measurementChange(series, day("2026-10-01"), day("2026-10-15")))).toEqual({ firstDay: "2026-10-01", lastDay: "2026-10-15", first: 84, last: 81.5, deltaCm: -2.5 });
    expect(value(measurementChange(series, day("2026-10-02"), day("2026-12-31")))).toMatchObject({ first: 83, last: 80, deltaCm: -3 });
  });

  it("has no verdict with fewer than two recorded values, never zero", () => {
    expect(value(measurementChange(series, day("2026-10-09"), day("2026-10-20")))).toBeNull();
    expect(value(measurementChange(series, day("2026-12-01"), day("2026-12-31")))).toBeNull();
    expect(value(measurementChange([], day("2026-10-01"), day("2026-10-31")))).toBeNull();
  });

  it("rejects a bad or reversed range", () => {
    expect(measurementChange(series, day("2026-10-15"), day("2026-10-01"))).toEqual({ ok: false, error: "invalid-range" });
    expect(measurementChange(series, "nope" as IsoDate, day("2026-10-01"))).toEqual({ ok: false, error: "invalid-day" });
  });

  it("between two exact days needs both", () => {
    expect(value(measurementChangeBetween(series, day("2026-10-01"), day("2026-10-15")))).toBe(-2.5);
    expect(value(measurementChangeBetween(series, day("2026-10-01"), day("2026-10-02")))).toBeNull();
    expect(measurementChangeBetween(series, day("2026-10-01"), "x" as IsoDate)).toEqual({ ok: false, error: "invalid-day" });
  });
});

describe("measurementAverage", () => {
  const series = measurementSeries([m("2026-10-01", 80), m("2026-10-03", 82), m("2026-10-04", 84)], "waist");

  it("is the movingAverage of the weight spread over the calendar: gaps are not filled, not zero", () => {
    const out = value(measurementAverage(series, day("2026-10-01"), day("2026-10-05"), 3));
    expect(out.map((p) => [p.day, p.average, p.samples])).toEqual([
      ["2026-10-01", 80, 1],
      ["2026-10-02", 80, 1],
      ["2026-10-03", 81, 2],
      ["2026-10-04", 83, 2],
      ["2026-10-05", 83, 2],
    ]);
    expect(out[2]!.coverage).toBeCloseTo(2 / 3);
  });

  it("null average where the window holds nothing; errors pass through", () => {
    expect(value(measurementAverage(series, day("2026-09-20"), day("2026-09-21"), 2)).map((p) => p.average)).toEqual([null, null]);
    expect(measurementAverage(series, day("2026-10-01"), day("2026-10-05"), 0)).toEqual({ ok: false, error: "invalid-window" });
    expect(measurementAverage(series, day("2026-10-05"), day("2026-10-01"), 3)).toEqual({ ok: false, error: "invalid-range" });
  });
});
