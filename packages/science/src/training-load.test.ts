import { addDays, isIsoDate, type IsoDate } from "@sinew/domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sessionLoad, weeklyLoad, type LoadSession } from "./index";
import { Fraction, relativeError } from "./test-support/exact";

const ON = { enabled: true };
const iso = (text: string): IsoDate => {
  if (!isIsoDate(text)) throw new Error(text);
  return text;
};
/** A Monday. */
const MON = iso("2026-11-02");
const at = (offset: number, minutes: number, rpe: number | null): LoadSession => ({ day: addDays(MON, offset), minutes, rpe });
const week = (sessions: readonly LoadSession[], day = MON) => {
  const r = weeklyLoad(sessions, day, ON);
  if (r.status !== "ok") throw new Error("expected ok");
  return r.value;
};

describe("SCI-TR-07 load of a session", () => {
  it("matches the worked example of the source: 87 min at RPE 4 = 348 AU, estimated", () => {
    expect(sessionLoad({ rpe: 4, minutes: 87 }, ON)).toEqual({ status: "ok", value: { value: 348, unit: "AU", provenance: "estimated", method: { id: "SCI-TR-07", version: 1 } } });
  });
  it("gives no number for an effort off the scale, a duration that is not one, or switched off", () => {
    for (const rpe of [0, 11, 5.5, Number.NaN]) expect(sessionLoad({ rpe, minutes: 60 }, ON).status).toBe("invalid");
    for (const minutes of [0, -1, 1441, Number.NaN, Number.POSITIVE_INFINITY]) expect(sessionLoad({ rpe: 5, minutes }, ON).status).toBe("invalid");
    expect(sessionLoad({ rpe: 4, minutes: 87 }, { enabled: false })).toMatchObject({ status: "invalid", issues: [{ code: "method_disabled" }] });
    expect(weeklyLoad([], MON, { enabled: false })).toMatchObject({ status: "invalid", issues: [{ code: "method_disabled" }] });
  });
});

describe("SCI-TR-07 load of the week", () => {
  it("matches the registry vector: 87 min at 4 and 52.5 min at 7 = 715.5 AU, and the session without an effort is missing, not zero", () => {
    expect(week([at(0, 87, 4), at(3, 52.5, 7), at(6, 60, null)]).week).toMatchObject({ monday: MON, load: { value: 715.5, unit: "AU", provenance: "estimated" }, counted: 2, missing: 1 });
  });
  it("agrees with a second path in exact fractions: the minutes of each RPE level first, then the levels", () => {
    const session = fc.record({ day: fc.integer({ min: 0, max: 6 }), seconds: fc.integer({ min: 1, max: 86_400 }), rpe: fc.integer({ min: 1, max: 10 }) });
    fc.assert(
      fc.property(fc.array(session, { minLength: 1, maxLength: 20 }), (list) => {
        let exact = Fraction.of(0);
        for (let level = 1; level <= 10; level += 1) {
          const seconds = list.filter((s) => s.rpe === level).reduce((sum, s) => sum + BigInt(s.seconds), 0n);
          exact = exact.add(new Fraction(BigInt(level) * seconds, 60n));
        }
        const load = week(list.map((s) => at(s.day, s.seconds / 60, s.rpe))).week.load;
        expect(relativeError(load?.value ?? Number.NaN, exact.toNumber())).toBeLessThan(1e-9);
      }),
    );
  });
  it("counts Monday to Sunday whatever the day asked, and leaves the neighbours to their weeks", () => {
    const sessions = [at(-1, 10, 1), at(0, 20, 2), at(6, 30, 3), at(7, 40, 4)];
    for (const offset of [0, 3, 6]) expect(week(sessions, addDays(MON, offset)).week.load?.value).toBe(130);
    expect(week(sessions).previous.at(-1)?.load?.value).toBe(10);
  });
  it("a week with no session, or with none that has an effort, has no load (never 0)", () => {
    expect(week([]).week).toMatchObject({ load: null, counted: 0, missing: 0 });
    expect(week([at(1, 45, null)]).week).toMatchObject({ load: null, counted: 0, missing: 1 });
    expect(week([at(1, 5000, 5)]).week).toMatchObject({ load: null, counted: 0, missing: 1 });
  });
  it("compares only with the complete weeks before: 300, 420 and 600 with a partial one = mean 440 over 3", () => {
    const r = week([at(-28, 100, 3), at(-21, 70, 6), at(-14, 60, 9), at(-13, 60, null), at(-7, 100, 6), at(-29, 1000, 10), at(0, 50, 5)]);
    expect(r.previous.map((w) => [w.monday, w.load?.value, w.missing])).toEqual([["2026-10-05", 300, 0], ["2026-10-12", 420, 0], ["2026-10-19", 540, 1], ["2026-10-26", 600, 0]]);
    expect(r.previousMean).toMatchObject({ load: { value: 440, unit: "AU", provenance: "estimated" }, weeks: 3 });
    // The second path of the mean, by hand: (300 + 420 + 600) / 3.
    expect(new Fraction(1320n, 3n).toNumber()).toBe(r.previousMean?.load.value);
  });
  it("without a complete week before there is nothing to compare with", () => {
    expect(week([at(0, 50, 5), at(-7, 50, null)]).previousMean).toBeNull();
  });
});
