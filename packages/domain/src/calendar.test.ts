import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, addMonths, daysBetween, fromDayNumber, isIsoDate, isMonday, mondayOf, toDayNumber, weekdayIndex, type IsoDate } from "./calendar";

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

describe("weekdays, in one place (audit B4)", () => {
  it("weekdayIndex counts from Monday, across years and before 1970", () => {
    expect(weekdayIndex(day("2026-10-26"))).toBe(0); // Monday
    expect(weekdayIndex(day("2026-11-01"))).toBe(6); // Sunday
    expect(weekdayIndex(day("1970-01-01"))).toBe(3); // Thursday
    expect(weekdayIndex(day("1969-12-29"))).toBe(0); // Monday before day 0
    expect(isMonday(day("2026-10-26"))).toBe(true);
    expect(isMonday(day("2026-10-27"))).toBe(false);
    expect(mondayOf(day("2026-01-01"))).toBe("2025-12-29");
  });

  it("agrees with a second way: seven days later is the same weekday, the next day is the next one", () => {
    fc.assert(
      fc.property(fc.integer({ min: -100_000, max: 100_000 }), (n) => {
        const date = fromDayNumber(n);
        expect(weekdayIndex(addDays(date, 7))).toBe(weekdayIndex(date));
        expect(weekdayIndex(addDays(date, 1))).toBe((weekdayIndex(date) + 1) % 7);
        expect(isMonday(mondayOf(date))).toBe(true);
        expect(daysBetween(mondayOf(date), date)).toBe(weekdayIndex(date));
      }),
      { seed: 20261102, numRuns: 300 },
    );
  });
});

describe("addMonths", () => {
  it("keeps the day of the month and clamps to the last day of a shorter month", () => {
    expect(addMonths("2026-01-31" as IsoDate, 1)).toBe("2026-02-28");
    expect(addMonths("2028-01-31" as IsoDate, 1)).toBe("2028-02-29");
    expect(addMonths("2026-03-15" as IsoDate, -3)).toBe("2025-12-15");
    expect(addMonths("2026-12-25" as IsoDate, 12)).toBe("2027-12-25");
    expect(addMonths("2024-02-29" as IsoDate, -12)).toBe("2023-02-28");
  });
  it("agrees with an independent calculation through UTC dates over every day of two years", () => {
    for (let n = toDayNumber("2023-01-01" as IsoDate); n < toDayNumber("2025-01-01" as IsoDate); n += 1) {
      const day = fromDayNumber(n);
      for (const by of [-12, -1, 1, 12]) {
        const d = new Date(`${day}T00:00:00Z`);
        const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1));
        const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
        target.setUTCDate(Math.min(d.getUTCDate(), last));
        expect(addMonths(day, by)).toBe(target.toISOString().slice(0, 10));
      }
    }
  });
});
