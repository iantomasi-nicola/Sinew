import { bodyMeasurementToData } from "@sinew/data";
import { createBodyMeasurement, type BodySite, type IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { dayEntries, readMeasurements, siteSummaries } from "./model";

const day = (text: string): IsoDate => text as IsoDate;
let n = 0;
function record(d: string, site: BodySite, cm: number) {
  const made = createBodyMeasurement({ id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, day: day(d), site, valueCm: cm });
  if (!made.ok) throw new Error(made.error);
  return { collection: "body_measurements", id: made.value.id, data: bodyMeasurementToData(made.value), hlc: "x", deleted: false } as never;
}

describe("readMeasurements", () => {
  it("keeps the readable ones and counts the rest instead of hiding them", () => {
    const bad = { collection: "body_measurements", id: "00000000-0000-4000-8000-0000000000ff", data: { id: "00000000-0000-4000-8000-0000000000ff", day: "2026-02-30", site: "waist", valueCm: 80 }, hlc: "x", deleted: false } as never;
    const read = readMeasurements([record("2026-11-01", "waist", 80), bad]);
    expect(read.items).toHaveLength(1);
    expect(read.rejected).toBe(1);
  });
});

describe("siteSummaries", () => {
  it("gives the latest value, the one before it and the difference in cm, by plain subtraction", () => {
    const { items } = readMeasurements([record("2026-10-01", "waist", 84), record("2026-11-01", "waist", 82.5), record("2026-11-01", "chest", 100)]);
    const rows = siteSummaries(items);
    const waist = rows.find((r) => r.site === "waist");
    expect(waist?.latest).toEqual({ day: "2026-11-01", value: 82.5 });
    expect(waist?.previous).toEqual({ day: "2026-10-01", value: 84 });
    expect(waist?.deltaCm).toBeCloseTo(-1.5, 10);
  });
  it("a single reading has no change, and a site never recorded is not zero", () => {
    const { items } = readMeasurements([record("2026-11-01", "chest", 100)]);
    const rows = siteSummaries(items);
    expect(rows.find((r) => r.site === "chest")?.deltaCm).toBeNull();
    const hips = rows.find((r) => r.site === "hips");
    expect(hips?.latest).toBeNull();
    expect(hips?.deltaCm).toBeNull();
    expect(rows).toHaveLength(10);
  });
});

describe("dayEntries", () => {
  it("returns, by site, the record already saved for that day, so saving again edits it", () => {
    const { items } = readMeasurements([record("2026-11-01", "waist", 82), record("2026-11-02", "waist", 81)]);
    const entries = dayEntries(items, day("2026-11-01"));
    expect(entries.get("waist")?.value).toBe(82);
    expect(entries.has("chest")).toBe(false);
  });
});
