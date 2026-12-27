import { createHealthMeasure, type HealthMeasureInput, type IsoDate } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { exportTables, healthMeasureFromData, healthMeasureToData, type StoredRecord } from "./index";

const id = "00000000-0000-4000-8000-000000000001";
const base = { id, day: "2026-12-01" as IsoDate };
const inputs: readonly HealthMeasureInput[] = [
  { ...base, kind: "pressure", systolic: 121, diastolic: 78, pulse: 58, time: "07:10", note: "seduto" },
  { ...base, kind: "glucose", value: 5.1, unit: "mmol/L", moment: "fasting", range: { low: 3.9, high: 5.8 } },
  { ...base, kind: "labs", attachment: "Referto\nriga 2", results: [{ name: "PCR", value: 0.5, bound: "below", unit: "mg/L", range: { high: 5 } }, { name: "Ferritina", value: 88, unit: "ng/mL" }] },
];

describe("health_measurements bridge", () => {
  it("goes out as JSON and comes back the same, unit and range as typed", () => {
    for (const input of inputs) {
      const made = createHealthMeasure(input);
      if (!made.ok) throw new Error(made.error);
      const data: unknown = JSON.parse(JSON.stringify(healthMeasureToData(made.value)));
      expect(healthMeasureFromData(data)).toEqual({ ok: true, value: made.value });
    }
  });
  it("keeps the ranges the person wrote for a blood pressure (SNW-4001)", () => {
    const made = createHealthMeasure({ ...base, kind: "pressure", systolic: 135, diastolic: 85, systolicRange: { high: 130 }, diastolicRange: { low: 60, high: 80 } });
    if (!made.ok) throw new Error(made.error);
    const data: unknown = JSON.parse(JSON.stringify(healthMeasureToData(made.value)));
    expect(healthMeasureFromData(data)).toEqual({ ok: true, value: made.value });
  });
  it("ignores fields it does not know and reads null as absent", () => {
    expect(healthMeasureFromData({ ...inputs[0], pulse: null, futureField: 1 })).toMatchObject({ ok: true, value: { systolic: 121 } });
  });
  it("ends in one line for anything else", () => {
    for (const bad of [null, {}, { ...inputs[0], kind: "weight" }, { ...inputs[0], day: "2026-13-01" }, { ...inputs[0], systolic: "121" }, { ...inputs[1], unit: "g/L" }, { ...inputs[2], results: [] }]) {
      const read = healthMeasureFromData(bad);
      expect(read.ok).toBe(false);
      if (!read.ok) expect(read.error).not.toContain("\n");
    }
  });
  it("is exported as three tables; blood tests have one row per result with the range as typed", () => {
    const records = inputs.map((input, i): StoredRecord => ({ collection: "health_measurements", id: `00000000-0000-4000-8000-00000000000${i + 1}`, data: { ...input, id: `00000000-0000-4000-8000-00000000000${i + 1}` } as never, hlc: "000000000000001-0000-test" as never, deleted: false }));
    const { tables, skipped } = exportTables(records, { header: (_, c) => c });
    expect(skipped).toEqual([]);
    const cells = (name: string) => tables.find((t) => t.name === name)?.rows.map((row) => row.map((c) => c?.value ?? null));
    expect(cells("blood_pressure")).toEqual([["2026-12-01", "07:10", "121", "78", "58", "seduto", null]]);
    expect(cells("blood_glucose")).toEqual([["2026-12-01", null, "fasting", "5.1", "mmol/L", "3.9", "5.8", null, null]]);
    expect(cells("lab_results")).toEqual([
      ["2026-12-01", null, "Ferritina", null, "88", "ng/mL", null, null, null, "Referto\nriga 2"],
      ["2026-12-01", null, "PCR", "below", "0.5", "mg/L", null, "5", null, "Referto\nriga 2"],
    ]);
  });
});
