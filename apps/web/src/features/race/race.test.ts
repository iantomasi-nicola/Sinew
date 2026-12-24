import { createActivity, createPersonalRecord, createPlannedWorkout, createRaceGoal, isIsoDate, type Activity, type IsoDate, type PersonalRecord } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { countdown, forecastRace, meanPace, parseClock, planLeft, raceSplits, recentEfforts } from "./race";

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(s);
  return s;
};
const TODAY = day("2026-11-04");

const run = (id: string, d: string, meters: number, seconds: number, sport = "running"): Activity => {
  const made = createActivity({ id, source: "intervals", sport, day: day(d), durationSeconds: seconds, distanceMeters: meters });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const best = (id: string, d: string, subject: string, seconds: number): PersonalRecord => {
  const made = createPersonalRecord({ id, kind: "best-time", subject, value: seconds, unit: "s", day: day(d) });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};

// Hand-computed: 1290 s over 5 km → 10 km: 1290 * 2^1.07 = 2708.3 s, band 1290 * 2^1.06 = 2689.5 and 1290 * 2^1.08 = 2727.0.
describe("recentEfforts", () => {
  it("keeps only running, 3 km..half marathon, in the last 56 days", () => {
    const efforts = recentEfforts(
      [
        run("a", "2026-10-30", 5000, 1290),
        run("old", "2026-09-01", 5000, 1290),
        run("short", "2026-10-30", 2000, 500),
        run("long", "2026-10-30", 25000, 9000),
        run("bike", "2026-10-30", 20000, 3000, "cycling"),
        run("future", "2026-11-05", 5000, 1290),
      ],
      [best("r1", "2026-10-20", "5 km", 1260), best("r2", "2026-10-20", "Pull-up", 5), best("r3", "2026-10-20", "400 m", 70)],
      TODAY,
    );
    expect(efforts.map((e) => e.id).sort()).toEqual(["a", "r1"]);
  });
});

describe("forecastRace", () => {
  it("matches the hand computation and carries the 1.06-1.08 band", () => {
    const f = forecastRace(10000, recentEfforts([run("a", "2026-10-30", 5000, 1290)], [], TODAY));
    if (f.status !== "ready") throw new Error(f.status);
    expect(f.seconds).toBeCloseTo(2708.3, 0);
    expect(f.lowSeconds).toBeCloseTo(2689.5, 0);
    expect(f.highSeconds).toBeCloseTo(2727.0, 0);
    // Second route: exp(k ln 2).
    expect(f.seconds).toBeCloseTo(1290 * Math.exp(1.07 * Math.LN2), 6);
    expect(f.provenance).toBe("estimated");
    expect(f.asOf).toBe("2026-10-30");
  });

  it("uses the fastest prediction and lists every effort looked at", () => {
    const f = forecastRace(10000, recentEfforts([run("easy", "2026-10-30", 12000, 4200)], [best("test", "2026-10-25", "5 km", 1260)], TODAY));
    if (f.status !== "ready") throw new Error(f.status);
    expect(f.basis.id).toBe("test");
    expect(f.efforts.map((e) => e.id)).toEqual(["test", "easy"]);
    expect(f.asOf).toBe("2026-10-30");
  });

  it("says there is not enough data instead of inventing a number", () => {
    expect(forecastRace(10000, [])).toEqual({ status: "insufficient" });
    expect(forecastRace(10000, recentEfforts([run("short", "2026-10-30", 1500, 400)], [], TODAY))).toEqual({ status: "insufficient" });
  });

  it("gives no number for a target under 3 km, where the formula was never checked", () => {
    expect(forecastRace(1500, recentEfforts([run("a", "2026-10-30", 5000, 1290)], [], TODAY))).toEqual({ status: "too-short" });
    expect(forecastRace(3000, recentEfforts([run("a", "2026-10-30", 5000, 1290)], [], TODAY)).status).toBe("ready");
  });

  it("refuses a target beyond the half marathon", () => {
    expect(forecastRace(42195, recentEfforts([run("a", "2026-10-30", 5000, 1290)], [], TODAY))).toEqual({ status: "beyond-half-marathon" });
  });
});

describe("raceSplits", () => {
  it("even: 45:00 over 10 km is 270 s per km, cumulative at 2700", () => {
    const s = raceSplits(10000, 2700, "even");
    expect(s).toHaveLength(10);
    expect(s.every((x) => Math.abs(x.paceSecondsPerKm - 270) < 1e-9)).toBe(true);
    expect(s[9]?.cumulativeSeconds).toBeCloseTo(2700, 9);
  });
  it("negative: first half 275.4 s/km, second 264.6 s/km (270 * 1.02 and * 0.98)", () => {
    const s = raceSplits(10000, 2700, "negative");
    expect(s[0]?.paceSecondsPerKm).toBeCloseTo(275.4, 9);
    expect(s[4]?.paceSecondsPerKm).toBeCloseTo(275.4, 9);
    expect(s[5]?.paceSecondsPerKm).toBeCloseTo(264.6, 9);
    expect(s[9]?.cumulativeSeconds).toBeCloseTo(2700, 9);
    expect(s[4]?.cumulativeSeconds).toBeCloseTo(1377, 9);
  });
  it("a partial last kilometre keeps the total and its own length", () => {
    const s = raceSplits(21097.5, 6000, "even");
    expect(s).toHaveLength(22);
    expect((s[21]?.toMeters ?? 0) - (s[21]?.fromMeters ?? 0)).toBeCloseTo(97.5, 9);
    expect(s[21]?.cumulativeSeconds).toBeCloseTo(6000, 9);
    expect(s[21]?.seconds).toBeCloseTo((6000 * 97.5) / 21097.5, 9);
  });
  it("mean pace", () => {
    expect(meanPace(10000, 2700)).toBe(270);
  });
});

describe("countdown and plan", () => {
  const race = (() => {
    const r = createRaceGoal({ id: "r", name: "StraMilano Sotto Zero", day: day("2026-11-29"), distanceMeters: 10000 });
    if (!r.ok) throw new Error(r.error);
    return r.value;
  })();
  it("counts the days between 4 Nov and 29 Nov: 25 days, 3 full weeks", () => {
    expect(countdown(race, TODAY)).toEqual({ days: 25, weeks: 3, phase: "upcoming" });
    expect(countdown(race, day("2026-11-29")).phase).toBe("today");
    expect(countdown(race, day("2026-12-01"))).toEqual({ days: -2, weeks: 0, phase: "past" });
  });
  it("sums the plan between today and the race, with unknown durations kept apart", () => {
    const w = (id: string, d: string, sport: string, sec?: number) => {
      const made = createPlannedWorkout({ id, day: day(d), title: id, sport, script: "", source: "local", sync: "local-only", ...(sec === undefined ? {} : { durationSeconds: sec }) } as never);
      if (!made.ok) throw new Error(String(made.error));
      return made.value;
    };
    const left = planLeft([w("a", "2026-11-05", "running", 3000), w("b", "2026-11-29", "running"), w("c", "2026-11-30", "running", 900), w("d", "2026-11-03", "running", 900), w("e", "2026-11-10", "strength", 3600)], TODAY, day("2026-11-29"));
    expect(left).toEqual({ workouts: 3, running: 2, knownSeconds: 6600, unknownDuration: 1 });
  });
});

describe("parseClock", () => {
  it("reads mm:ss and h:mm:ss, nothing else", () => {
    expect(parseClock("45:00")).toBe(2700);
    expect(parseClock("1:05:30")).toBe(3930);
    expect(parseClock("75:00")).toBe(4500);
    for (const bad of ["", "45", "45:60", "1:75:00", "a:b", "0:00", "45:00:00:00"]) expect(parseClock(bad)).toBeNull();
  });
});
