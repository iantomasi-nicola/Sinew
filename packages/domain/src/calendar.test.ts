import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, daysBetween, fromDayNumber, isIsoDate, toDayNumber, type IsoDate } from "./calendar";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(`not a date: ${s}`);
  return s;
};

describe("isIsoDate", () => {
  it.each(["2026-10-27", "2024-02-29", "2000-02-29", "0001-01-01", "2026-12-31"])("accepts %s", (s) => {
    expect(isIsoDate(s)).toBe(true);
  });
  it.each(["2026-02-29", "1900-02-29", "2100-02-29", "2026-13-01", "2026-00-10", "2026-04-31", "2026-4-1", "26-10-27", "", "2026-10-27T10:00", 20261027, null])(
    "rejects %s",
    (s) => {
      expect(isIsoDate(s)).toBe(false);
    },
  );
});

describe("day numbers against values computed independently (UTC milliseconds / 86 400 000)", () => {
  it.each([
    ["1970-01-01", 0],
    ["1969-12-31", -1],
    ["2024-02-29", 19782],
    ["2026-10-27", 20753],
    ["2100-03-01", 47541],
  ] as const)("%s is day %i", (s, n) => {
    expect(toDayNumber(day(s))).toBe(n);
    expect(fromDayNumber(n)).toBe(s);
  });
});

describe("calendar arithmetic", () => {
  it("crosses month, year and leap boundaries", () => {
    expect(addDays(day("2026-10-27"), 5)).toBe("2026-11-01");
    expect(addDays(day("2026-12-31"), 1)).toBe("2027-01-01");
    expect(addDays(day("2024-02-28"), 1)).toBe("2024-02-29");
    expect(addDays(day("2026-02-28"), 1)).toBe("2026-03-01");
    expect(addDays(day("2026-03-01"), -1)).toBe("2026-02-28");
  });

  it("round-trips every day number and keeps string order equal to time order", () => {
    fc.assert(
      fc.property(fc.integer({ min: -700_000, max: 2_000_000 }), fc.integer({ min: 1, max: 4000 }), (n, step) => {
        const d = fromDayNumber(n);
        expect(isIsoDate(d)).toBe(true);
        expect(toDayNumber(d)).toBe(n);
        const later = addDays(d, step);
        expect(daysBetween(d, later)).toBe(step);
        expect(d < later).toBe(true);
      }),
      { seed: 20261027, numRuns: 500 },
    );
  });
});
