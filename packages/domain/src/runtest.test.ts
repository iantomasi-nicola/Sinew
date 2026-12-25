import { describe, expect, it } from "vitest";
import { createRunTest, lastRunTestDay, RUN_TEST_KINDS, sortRunTests, type RunTest, type RunTestInput } from "./index";
import type { IsoDate } from "./calendar";

const day = (d: string): IsoDate => d as IsoDate;
const base = { id: "a", day: day("2026-12-01"), kind: "5k" } as const;
const make = (input: RunTestInput): RunTest => {
  const made = createRunTest(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const failure = (input: RunTestInput): string => {
  const made = createRunTest(input);
  return made.ok ? "ok" : made.error;
};

describe("a running test (SNW-4601)", () => {
  it("can be a date and a kind alone: the outcome is optional and never invented", () => {
    const t = make(base);
    expect(t.durationSeconds).toBeUndefined();
    expect(t.distanceMeters).toBeUndefined();
    expect(t.provenance).toBe("measured");
  });
  it("keeps the outcome the person typed, as it is", () => {
    const t = make({ ...base, durationSeconds: 1320, note: " ok " });
    expect([t.durationSeconds, t.note]).toEqual([1320, "ok"]);
    expect(make({ ...base, kind: "30min", distanceMeters: 7400 }).distanceMeters).toBe(7400);
  });
  it("a zero or negative outcome is refused: null is not 0", () => {
    expect(failure({ ...base, durationSeconds: 0 })).toBe("invalid-duration");
    expect(failure({ ...base, durationSeconds: -5 })).toBe("invalid-duration");
    expect(failure({ ...base, durationSeconds: Number.NaN })).toBe("invalid-duration");
    expect(failure({ ...base, distanceMeters: 0 })).toBe("invalid-distance");
    expect(failure({ ...base, distanceMeters: 200_000 })).toBe("invalid-distance");
  });
  it("refuses a bad id, day, kind or note", () => {
    expect(failure({ ...base, id: " " })).toBe("invalid-id");
    expect(failure({ ...base, day: "2026-02-31" as IsoDate })).toBe("invalid-day");
    expect(failure({ ...base, kind: "marathon" as never })).toBe("invalid-kind");
    expect(failure({ ...base, note: "x".repeat(501) })).toBe("invalid-note");
    expect(RUN_TEST_KINDS).toEqual(["3k", "5k", "10k", "30min", "other"]);
  });
  it("sorts newest first and finds the latest day, or null when there is none", () => {
    const a = make({ ...base, id: "a", day: day("2026-10-01") });
    const b = make({ ...base, id: "b", day: day("2026-11-15") });
    expect(sortRunTests([a, b]).map((t) => t.id)).toEqual(["b", "a"]);
    expect(lastRunTestDay([a, b])).toBe("2026-11-15");
    expect(lastRunTestDay([])).toBeNull();
  });
});
