import { describe, expect, it } from "vitest";
import { fmt, isoDayNumber, linePath, nearestIndex, niceScale, runsOf, spreadIndices, steppedIndices, stepIndex } from "./geometry";

describe("niceScale", () => {
  it("rounds the limits outwards to a 1, 2 or 5 step", () => {
    expect(niceScale(0, 97)).toEqual({ min: 0, max: 100, ticks: [0, 50, 100] });
  });

  it("gives clean decimals, without floating point noise", () => {
    const scale = niceScale(0.1, 0.7);
    expect(scale.ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8]);
    expect(scale.min).toBeLessThanOrEqual(0.1);
    expect(scale.max).toBeGreaterThanOrEqual(0.7);
  });

  it("contains the data, including negative values", () => {
    const scale = niceScale(-3.2, 8.9);
    expect(scale.min).toBeLessThanOrEqual(-3.2);
    expect(scale.max).toBeGreaterThanOrEqual(8.9);
    expect(scale.ticks).toContain(0);
  });

  it("opens a flat range instead of dividing by zero", () => {
    const flat = niceScale(72, 72);
    expect(flat.max).toBeGreaterThan(flat.min);
    expect(flat.min).toBeLessThan(72);
    const zero = niceScale(0, 0);
    expect(zero.max).toBeGreaterThan(zero.min);
  });
});

describe("isoDayNumber", () => {
  it("counts days from 1970-01-01", () => {
    expect(isoDayNumber("1970-01-01")).toBe(0);
    expect(isoDayNumber("1970-01-02")).toBe(1);
    expect(isoDayNumber("1969-12-31")).toBe(-1);
    expect(isoDayNumber("2000-01-01")).toBe(10957);
  });

  it("agrees with the calendar across month ends and leap years", () => {
    const feb28 = isoDayNumber("2024-02-28");
    expect(isoDayNumber("2024-02-29")).toBe((feb28 ?? 0) + 1);
    expect(isoDayNumber("2024-03-01")).toBe((feb28 ?? 0) + 2);
    expect(isoDayNumber("2023-03-01")).toBe((isoDayNumber("2023-02-28") ?? 0) + 1);
    expect(isoDayNumber("2026-10-27")).toBe(20753);
  });

  it("refuses text that is not a real calendar date", () => {
    for (const bad of ["2023-02-29", "2024-13-01", "2024-00-10", "2024-04-31", "2024-4-3", "27/10/2026", "", "2026-10-27T10:00:00"]) {
      expect(isoDayNumber(bad), bad).toBeNull();
    }
  });
});

describe("runsOf", () => {
  it("breaks at a missing value and keeps a real 0", () => {
    const runs = runsOf([{ value: 0 }, { value: 2 }, { value: null }, { value: 3 }, { value: null }, { value: null }, { value: 0 }]);
    expect(runs.map((r) => r.map((p) => p.value))).toEqual([[0, 2], [3], [0]]);
  });

  it("returns no run when everything is missing", () => {
    expect(runsOf([{ value: null }])).toEqual([]);
    expect(runsOf([])).toEqual([]);
  });
});

describe("helpers", () => {
  it("writes short coordinates and never -0", () => {
    expect(fmt(1.23456)).toBe("1.23");
    expect(fmt(2)).toBe("2");
    expect(fmt(-0.001)).toBe("0");
  });

  it("builds a path", () => {
    expect(linePath([{ x: 0, y: 1.5 }, { x: 10, y: 2 }])).toBe("M0 1.5 L10 2");
  });

  it("spreads labels evenly and keeps the ends", () => {
    expect(spreadIndices(3, 4)).toEqual([0, 1, 2]);
    expect(spreadIndices(10, 4)).toEqual([0, 3, 6, 9]);
    expect(spreadIndices(0, 4)).toEqual([]);
  });

  it("steppedIndices keeps one step and the last item: twelve weeks never get two labels side by side", () => {
    expect(steppedIndices(12, 8)).toEqual([1, 3, 5, 7, 9, 11]);
    expect(steppedIndices(7, 8)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(steppedIndices(30, 8)).toEqual([1, 5, 9, 13, 17, 21, 25, 29]);
    expect(steppedIndices(0, 8)).toEqual([]);
  });
});

describe("nearestIndex", () => {
  it("picks the closest position, the earlier one on a tie, and nothing without positions", () => {
    expect(nearestIndex([10, 20, 30], 26)).toBe(2);
    expect(nearestIndex([10, 20, 30], 14)).toBe(0);
    expect(nearestIndex([10, 20], 15)).toBe(0);
    expect(nearestIndex([], 5)).toBeNull();
  });
});

describe("stepIndex", () => {
  it("starts from the latest value, stays inside the list and clears with Escape", () => {
    expect(stepIndex(null, 5, "ArrowLeft")).toBe(4);
    expect(stepIndex(null, 5, "ArrowRight")).toBe(4);
    expect(stepIndex(2, 5, "ArrowRight")).toBe(3);
    expect(stepIndex(4, 5, "ArrowRight")).toBe(4);
    expect(stepIndex(0, 5, "ArrowLeft")).toBe(0);
    expect(stepIndex(3, 5, "Home")).toBe(0);
    expect(stepIndex(1, 5, "End")).toBe(4);
    expect(stepIndex(1, 5, "Escape")).toBeNull();
  });
  it("ignores other keys and empty charts", () => {
    expect(stepIndex(1, 5, "a")).toBeUndefined();
    expect(stepIndex(null, 0, "ArrowLeft")).toBeUndefined();
  });
});
