import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, fromDayNumber, isIsoDate, toDayNumber, type IsoDate } from "./calendar";
import {
  ACTIVITY_LEVELS,
  ATHLETE_SEXES,
  PROFILE_AGE_MAX_YEARS,
  PROFILE_ENERGY_OFFSET_LIMIT_KCAL,
  PROFILE_HEIGHT_MAX_CM,
  PROFILE_HEIGHT_MIN_CM,
  PROFILE_PROVENANCES,
  athleteAgeOn,
  completedYears,
  createAthleteProfile,
  restingInputsOn,
  type AthleteProfile,
  type AthleteProfileInput,
} from "./profile";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}
const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const profile = (input: AthleteProfileInput): AthleteProfile => value(createAthleteProfile(input));

/**
 * Second road for whole years, on day numbers: this year's birthday is the first of its month plus (day - 1) days, so a
 * 29 February birthday rolls to 1 March in a common year; then compare day numbers instead of strings.
 */
function yearsByAnniversaries(birth: IsoDate, on: IsoDate): number | null {
  const [by, bm, bd] = birth.split("-").map(Number) as [number, number, number];
  const oy = Number(on.slice(0, 4));
  const at = (y: number, m: number, d: number): number => toDayNumber(day(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-01`)) + d - 1;
  const onN = toDayNumber(on);
  if (onN < at(by, bm, bd)) return null;
  return oy - by - (at(oy, bm, bd) > onN ? 1 : 0);
}

const dayArb = fc.integer({ min: toDayNumber(day("1900-01-01")), max: toDayNumber(day("2100-12-31")) }).map(fromDayNumber);
/** Days around the end of February, where 29 February may or may not exist. */
const februaryEndArb = fc.tuple(fc.integer({ min: 1890, max: 2110 }), fc.constantFrom("02-27", "02-28", "02-29", "03-01")).map(([y, md]) => `${y}-${md}`).filter(isIsoDate);
const anyDayArb = fc.oneof(dayArb, februaryEndArb);

describe("createAthleteProfile", () => {
  it("keeps every value with its origin and the unit of the height", () => {
    const p = profile({ sex: "female", birthDate: day("1994-03-02"), heightCm: 168.5, heightProvenance: "measured", activityLevel: "high", energyOffsetKcal: -300 });
    expect(p).toEqual({
      sex: { value: "female", provenance: "declared" },
      birth: { kind: "date", date: "1994-03-02", provenance: "declared" },
      height: { value: 168.5, unit: "cm", provenance: "measured" },
      activityLevel: { value: "high", provenance: "declared" },
      energyOffsetKcal: -300,
    });
    expect(Object.isFrozen(p)).toBe(true);
  });

  it("an empty profile is all unknown, never zero nor a default", () => {
    expect(profile({})).toEqual({ sex: null, birth: null, height: null, activityLevel: null, energyOffsetKcal: null });
  });

  it("a height without a stated origin is declared; an energy goal of 0 stays 0 (not unknown)", () => {
    const p = profile({ heightCm: 180, energyOffsetKcal: 0 });
    expect(p.height?.provenance).toBe("declared");
    expect(p.energyOffsetKcal).toBe(0);
  });

  it("takes a declared age on a day instead of a birth date", () => {
    expect(profile({ declaredAge: { years: 30, on: day("2026-10-28") } }).birth).toEqual({ kind: "age", years: 30, on: "2026-10-28", provenance: "declared" });
  });

  it.each([
    [{ sex: "other" as never }, "invalid-sex"],
    [{ heightCm: PROFILE_HEIGHT_MIN_CM - 0.1 }, "invalid-height"],
    [{ heightCm: PROFILE_HEIGHT_MAX_CM + 0.1 }, "invalid-height"],
    [{ heightCm: 1.8 }, "invalid-height"],
    [{ heightCm: Number.NaN }, "invalid-height"],
    [{ heightCm: 0 }, "invalid-height"],
    [{ heightCm: 180, heightProvenance: "derived" as never }, "invalid-height-provenance"],
    [{ birthDate: "1990-02-30" as IsoDate }, "invalid-birth-date"],
    [{ birthDate: day("1990-01-01"), declaredAge: { years: 30, on: day("2020-01-01") } }, "birth-date-and-age"],
    [{ declaredAge: { years: -1, on: day("2020-01-01") } }, "invalid-age"],
    [{ declaredAge: { years: 30.5, on: day("2020-01-01") } }, "invalid-age"],
    [{ declaredAge: { years: PROFILE_AGE_MAX_YEARS + 1, on: day("2020-01-01") } }, "invalid-age"],
    [{ declaredAge: { years: 30, on: "2020-13-01" as IsoDate } }, "invalid-age-day"],
    [{ activityLevel: "athlete" as never }, "invalid-activity-level"],
    [{ energyOffsetKcal: 10.5 }, "invalid-energy-offset"],
    [{ energyOffsetKcal: PROFILE_ENERGY_OFFSET_LIMIT_KCAL + 1 }, "invalid-energy-offset"],
  ])("refuses %j with %s", (input, error) => {
    expect(createAthleteProfile(input)).toEqual({ ok: false, error });
  });

  it("accepts every listed sex, level and provenance (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ATHLETE_SEXES),
        fc.constantFrom(...ACTIVITY_LEVELS),
        fc.constantFrom(...PROFILE_PROVENANCES),
        fc.double({ min: PROFILE_HEIGHT_MIN_CM, max: PROFILE_HEIGHT_MAX_CM, noNaN: true }),
        (sex, level, provenance, heightCm) => {
          const p = profile({ sex, activityLevel: level, heightCm, heightProvenance: provenance });
          expect(p.height).toEqual({ value: heightCm, unit: "cm", provenance });
          expect(p.sex?.value).toBe(sex);
          expect(p.activityLevel?.value).toBe(level);
        },
      ),
    );
  });
});

describe("completedYears", () => {
  it.each([
    ["1996-10-28", "2026-10-27", 29],
    ["1996-10-28", "2026-10-28", 30],
    ["2000-02-29", "2025-02-28", 24],
    ["2000-02-29", "2025-03-01", 25],
    ["2000-02-29", "2028-02-29", 28],
    ["2026-10-28", "2026-10-28", 0],
    ["2026-10-29", "2026-10-28", null],
  ])("born %s, on %s: %s", (birth, on, years) => {
    expect(completedYears(day(birth), day(on))).toBe(years);
  });

  it("agrees with counting the birthdays on the JavaScript calendar (two roads, property)", () => {
    fc.assert(fc.property(dayArb, dayArb, (a, b) => {
      expect(completedYears(a, b)).toBe(yearsByAnniversaries(a, b));
    }), { numRuns: 2000 });
  });
});

describe("athleteAgeOn", () => {
  it("no birth date nor age: unknown, not zero", () => {
    expect(athleteAgeOn(profile({}), day("2026-10-28"))).toEqual({ ok: true, value: null });
  });

  it("from a birth date: exact and declared; before the birth: none", () => {
    const p = profile({ birthDate: day("1996-10-28") });
    expect(value(athleteAgeOn(p, day("2026-10-28")))).toEqual({ minYears: 30, maxYears: 30, provenance: "declared" });
    expect(value(athleteAgeOn(p, day("1996-10-27")))).toBeNull();
  });

  it("from a declared age: exact on the same day of the year, a one-year window otherwise", () => {
    const p = profile({ declaredAge: { years: 30, on: day("2026-06-15") } });
    expect(value(athleteAgeOn(p, day("2026-06-15")))).toEqual({ minYears: 30, maxYears: 30, provenance: "declared" });
    expect(value(athleteAgeOn(p, day("2027-06-15")))).toEqual({ minYears: 31, maxYears: 31, provenance: "declared" });
    expect(value(athleteAgeOn(p, day("2026-10-28")))).toEqual({ minYears: 30, maxYears: 31, provenance: "estimated" });
    expect(value(athleteAgeOn(p, day("2026-01-10")))).toEqual({ minYears: 29, maxYears: 30, provenance: "estimated" });
  });

  it("a declared age on 29 February: someone born on 28 February of a common year is a candidate", () => {
    const p = profile({ declaredAge: { years: 26, on: day("2000-02-29") } });
    expect(value(athleteAgeOn(p, day("1974-02-28")))).toEqual({ minYears: 0, maxYears: 0, provenance: "declared" });
    expect(value(athleteAgeOn(p, day("1974-02-27")))).toBeNull();
  });

  it("refuses a day that is not a date", () => {
    expect(athleteAgeOn(profile({}), "2026-02-30" as IsoDate)).toEqual({ ok: false, error: "invalid-day" });
  });

  it("the window of a declared age is exactly the ages of every compatible birth date (two roads, property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 90 }), anyDayArb, fc.oneof(fc.integer({ min: -800, max: 4000 }), anyDayArb), (years, onDay, other) => {
        const target = typeof other === "number" ? addDays(onDay, other) : other;
        // Every birth date that makes the person `years` old on `onDay`: scan the window around it.
        const latest = toDayNumber(onDay) - years * 365 + 400;
        const ages: number[] = [];
        let anyUnborn = false;
        for (let n = latest - 3 * 366; n <= latest; n += 1) {
          const b = fromDayNumber(n);
          if (yearsByAnniversaries(b, onDay) !== years) continue;
          const a = yearsByAnniversaries(b, target);
          if (a === null) anyUnborn = true;
          else ages.push(a);
        }
        const got = value(athleteAgeOn(profile({ declaredAge: { years, on: onDay } }), target));
        if (anyUnborn || ages.length === 0) expect(got).toBeNull();
        else {
          const sorted = [...ages].sort((a, b) => a - b);
          const min = sorted[0];
          const max = sorted[sorted.length - 1];
          expect(got).toEqual({ minYears: min, maxYears: max, provenance: min === max ? "declared" : "estimated" });
        }
      }),
      { numRuns: 1500 },
    );
  });
});

describe("restingInputsOn", () => {
  const today = day("2026-10-28");

  it("gives sex, height in metres and whole years when all are known exactly", () => {
    const p = profile({ sex: "male", birthDate: day("1996-10-28"), heightCm: 178 });
    expect(value(restingInputsOn(p, today))).toEqual({ sex: "male", heightM: 1.78, ageYears: 30 });
  });

  it("names the first missing value and never assumes one", () => {
    expect(restingInputsOn(profile({ heightCm: 178, birthDate: day("1996-10-28") }), today)).toEqual({ ok: false, error: "missing-sex" });
    expect(restingInputsOn(profile({ sex: "male", birthDate: day("1996-10-28") }), today)).toEqual({ ok: false, error: "missing-height" });
    expect(restingInputsOn(profile({ sex: "male", heightCm: 178 }), today)).toEqual({ ok: false, error: "missing-age" });
    expect(restingInputsOn(profile({ sex: "male", heightCm: 178, birthDate: day("2027-01-01") }), today)).toEqual({ ok: false, error: "missing-age" });
  });

  it("an age known within a window is not rounded", () => {
    const p = profile({ sex: "female", heightCm: 165, declaredAge: { years: 30, on: day("2026-06-15") } });
    expect(restingInputsOn(p, today)).toEqual({ ok: false, error: "age-uncertain" });
    expect(value(restingInputsOn(p, day("2026-06-15")))).toEqual({ sex: "female", heightM: 1.65, ageYears: 30 });
  });

  it("the age it gives is the age from the birth date (property)", () => {
    fc.assert(
      fc.property(dayArb, dayArb, (birth, on) => {
        const r = restingInputsOn(profile({ sex: "male", heightCm: 180, birthDate: birth }), on);
        const years = yearsByAnniversaries(birth, on);
        expect(r).toEqual(years === null ? { ok: false, error: "missing-age" } : { ok: true, value: { sex: "male", heightM: 1.8, ageYears: years } });
      }),
    );
  });
});
