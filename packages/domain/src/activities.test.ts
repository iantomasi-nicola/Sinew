import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createActivity,
  oneSourcePerSession,
  volumeByWeek,
  weeklyKmHistory,
  weeklyKmProgress,
  weeklyVolume,
  type Activity,
  type ActivityInput,
  type ActivitySource,
} from "./activities";
import { addDays, isIsoDate, type IsoDate } from "./calendar";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(`not a date: ${s}`);
  return s;
};

// 2026-10-26 is a Monday.
const MONDAY = day("2026-10-26");

function act(id: string, source: ActivitySource, extra: Partial<ActivityInput> = {}): Activity {
  return value(
    createActivity({ id, source, sport: "running", day: MONDAY, durationSeconds: 2700, ...extra }),
  );
}

const PRIORITY: readonly ActivitySource[] = ["watch", "intervals", "app", "manual"];

describe("createActivity", () => {
  it("accepts a full activity and freezes it", () => {
    const a = act("a", "watch", { startMinute: 420, distanceMeters: 8000, elevationGainMeters: 50, avgHeartRate: 150, energyKcal: 500 });
    expect(a.distanceMeters).toBe(8000);
    expect(Object.isFrozen(a)).toBe(true);
  });
  it("keeps zero distance as zero and an absent one absent", () => {
    expect(act("a", "manual", { distanceMeters: 0 }).distanceMeters).toBe(0);
    expect("distanceMeters" in act("b", "manual")).toBe(false);
  });
  const base: ActivityInput = { id: "a", source: "manual", sport: "running", day: MONDAY, durationSeconds: 60 };
  it.each([
    ["invalid-id", { id: " " }],
    ["invalid-source", { source: "garmin" as ActivitySource }],
    ["invalid-sport", { sport: "" }],
    ["invalid-day", { day: "2026-02-30" as IsoDate }],
    ["invalid-start", { startMinute: 1440 }],
    ["invalid-start", { startMinute: -1 }],
    ["invalid-start", { startMinute: 7.5 }],
    ["invalid-duration", { durationSeconds: 0 }],
    ["invalid-duration", { durationSeconds: -5 }],
    ["invalid-duration", { durationSeconds: Number.NaN }],
    ["invalid-distance", { distanceMeters: -1 }],
    ["invalid-distance", { distanceMeters: Number.POSITIVE_INFINITY }],
    ["invalid-elevation", { elevationGainMeters: -3 }],
    ["invalid-heart-rate", { avgHeartRate: 29 }],
    ["invalid-heart-rate", { avgHeartRate: 251 }],
    ["invalid-energy", { energyKcal: -1 }],
  ] as const)("rejects with %s", (code, patch) => {
    expect(createActivity({ ...base, ...patch })).toEqual({ ok: false, error: code });
  });
  it("accepts the boundaries", () => {
    expect(createActivity({ ...base, startMinute: 0, avgHeartRate: 30, energyKcal: 0 }).ok).toBe(true);
    expect(createActivity({ ...base, startMinute: 1439, avgHeartRate: 250 }).ok).toBe(true);
  });
});

describe("oneSourcePerSession", () => {
  it("two recordings of the same 07:00-07:45 run count once, the watch wins", () => {
    const intervals = act("i", "intervals", { startMinute: 420 });
    const watch = act("w", "watch", { startMinute: 420 });
    const r = value(oneSourcePerSession([intervals, watch], { sourcePriority: PRIORITY }));
    expect(r.kept).toEqual([watch]);
    expect(r.duplicates).toEqual([{ activity: intervals, replacedBy: watch }]);
  });
  it("two real sessions at different hours stay two", () => {
    const morning = act("m", "watch", { startMinute: 420 });
    const evening = act("e", "watch", { startMinute: 1080 });
    const r = value(oneSourcePerSession([morning, evening], { sourcePriority: PRIORITY }));
    expect(r.kept).toEqual([morning, evening]);
    expect(r.duplicates).toEqual([]);
  });
  it("different sport or day is never the same session", () => {
    const run = act("r", "watch", { startMinute: 420 });
    const bike = act("b", "intervals", { startMinute: 420, sport: "cycling" });
    const next = act("n", "intervals", { startMinute: 420, day: addDays(MONDAY, 1) });
    expect(value(oneSourcePerSession([run, bike, next], { sourcePriority: PRIORITY })).duplicates).toEqual([]);
  });
  it("sport match ignores case and surrounding spaces", () => {
    const a = act("a", "watch", { startMinute: 420, sport: "Running" });
    const b = act("b", "intervals", { startMinute: 420, sport: " running " });
    expect(value(oneSourcePerSession([a, b], { sourcePriority: PRIORITY })).kept).toEqual([a]);
  });
  it("without a start time nothing can be declared a duplicate", () => {
    const a = act("a", "watch");
    const b = act("b", "intervals");
    const c = act("c", "intervals", { startMinute: 420 });
    const r = value(oneSourcePerSession([a, b, c], { sourcePriority: PRIORITY }));
    expect(r.kept).toEqual([a, b, c]);
    expect(r.duplicates).toEqual([]);
  });
  it("overlap is measured against the shorter: 20 of 30 minutes (0.67) passes 0.5 and fails 0.8", () => {
    // 07:00-07:30 and 07:10-08:10: overlap 20 min, shorter is 30 min.
    const short = act("s", "watch", { startMinute: 420, durationSeconds: 1800 });
    const long = act("l", "intervals", { startMinute: 430, durationSeconds: 3600 });
    expect(value(oneSourcePerSession([short, long], { sourcePriority: PRIORITY })).kept).toEqual([short]);
    expect(value(oneSourcePerSession([short, long], { sourcePriority: PRIORITY, minOverlapShare: 0.8 })).kept).toEqual([short, long]);
  });
  it("exactly the minimum share counts as the same session; back-to-back does not", () => {
    // 07:00-08:00 and 07:30-08:30: overlap 30 of 60 = 0.5 exactly.
    const a = act("a", "watch", { startMinute: 420, durationSeconds: 3600 });
    const b = act("b", "intervals", { startMinute: 450, durationSeconds: 3600 });
    expect(value(oneSourcePerSession([a, b], { sourcePriority: PRIORITY })).duplicates).toHaveLength(1);
    const after = act("c", "intervals", { startMinute: 480, durationSeconds: 3600 });
    expect(value(oneSourcePerSession([a, after], { sourcePriority: PRIORITY })).duplicates).toEqual([]);
  });
  it("on equal priority the first in input order is kept", () => {
    const first = act("1", "intervals", { startMinute: 420 });
    const second = act("2", "intervals", { startMinute: 420 });
    const r = value(oneSourcePerSession([first, second], { sourcePriority: PRIORITY }));
    expect(r.kept).toEqual([first]);
    expect(r.duplicates[0]?.replacedBy).toBe(first);
  });
  it("a source missing from the priority list ranks last", () => {
    const manual = act("m", "manual", { startMinute: 420 });
    const watch = act("w", "watch", { startMinute: 420 });
    expect(value(oneSourcePerSession([manual, watch], { sourcePriority: ["watch"] })).kept).toEqual([watch]);
    expect(value(oneSourcePerSession([watch, manual], { sourcePriority: [] })).kept).toEqual([watch]);
  });
  it("three recordings of one session collapse onto the best one", () => {
    const m = act("m", "manual", { startMinute: 420 });
    const i = act("i", "intervals", { startMinute: 421 });
    const w = act("w", "watch", { startMinute: 422 });
    const r = value(oneSourcePerSession([m, i, w], { sourcePriority: PRIORITY }));
    expect(r.kept).toEqual([w]);
    expect(r.duplicates.map((d) => d.activity.id)).toEqual(["m", "i"]);
    expect(r.duplicates.every((d) => d.replacedBy === w)).toBe(true);
  });
  it("rejects hostile options", () => {
    const a = [act("a", "watch", { startMinute: 1 })];
    for (const share of [0, -1, 1.5, Number.NaN]) {
      expect(oneSourcePerSession(a, { sourcePriority: PRIORITY, minOverlapShare: share })).toEqual({ ok: false, error: "invalid-overlap-share" });
    }
  });
  it("does not mutate a frozen input", () => {
    const input = Object.freeze([act("a", "watch", { startMinute: 420 }), act("b", "intervals", { startMinute: 420 })]);
    expect(() => oneSourcePerSession(input, { sourcePriority: Object.freeze([...PRIORITY]) })).not.toThrow();
    expect(input.map((x) => x.id)).toEqual(["a", "b"]);
  });

  const arbActivity = fc.record({
    id: fc.uuid(),
    source: fc.constantFrom<ActivitySource>(...PRIORITY),
    sport: fc.constantFrom("running", "cycling"),
    dayOffset: fc.integer({ min: 0, max: 1 }),
    startMinute: fc.option(fc.integer({ min: 0, max: 1439 }), { nil: undefined }),
    durationSeconds: fc.integer({ min: 60, max: 14400 }),
  });
  type Row = { id: string; source: ActivitySource; sport: string; dayOffset: number; startMinute: number | undefined; durationSeconds: number };
  const build = (rows: readonly Row[]): Activity[] =>
    rows.map((r) =>
      act(r.id, r.source, {
        sport: r.sport,
        day: addDays(MONDAY, r.dayOffset),
        durationSeconds: r.durationSeconds,
        ...(r.startMinute === undefined ? {} : { startMinute: r.startMinute }),
      }),
    );

  it("property: kept and duplicates together are exactly the input, none lost, none twice", () => {
    fc.assert(
      fc.property(fc.array(arbActivity, { maxLength: 12 }), fc.double({ min: 0.05, max: 1, noNaN: true }), (rows, share) => {
        const input = build(rows);
        const r = value(oneSourcePerSession(input, { sourcePriority: PRIORITY, minOverlapShare: share }));
        const ids = [...r.kept.map((a) => a.id), ...r.duplicates.map((d) => d.activity.id)].sort();
        expect(ids).toEqual(input.map((a) => a.id).sort());
        for (const d of r.duplicates) expect(r.kept).toContain(d.replacedBy);
      }),
    );
  });
  it("property: activities without a start time are always kept", () => {
    fc.assert(
      fc.property(fc.array(arbActivity, { maxLength: 12 }), (rows) => {
        const input = build(rows);
        const r = value(oneSourcePerSession(input, { sourcePriority: PRIORITY }));
        for (const a of input) if (a.startMinute === undefined) expect(r.kept).toContain(a);
      }),
    );
  });
  it("property: the result does not depend on how many times it is computed, and a merged list is stable", () => {
    fc.assert(
      fc.property(fc.array(arbActivity, { maxLength: 12 }), (rows) => {
        const input = build(rows);
        const once = value(oneSourcePerSession(input, { sourcePriority: PRIORITY }));
        expect(value(oneSourcePerSession(input, { sourcePriority: PRIORITY }))).toEqual(once);
        expect(value(oneSourcePerSession(once.kept, { sourcePriority: PRIORITY })).duplicates).toEqual([]);
      }),
    );
  });
});

describe("weeklyVolume and volumeByWeek", () => {
  const week = [
    act("1", "watch", { day: MONDAY, durationSeconds: 3000, distanceMeters: 10000 }),
    act("2", "watch", { day: addDays(MONDAY, 6), durationSeconds: 1800, distanceMeters: 5200 }),
    act("3", "watch", { day: addDays(MONDAY, 2), sport: "calisthenics", durationSeconds: 3600 }),
    act("4", "watch", { day: addDays(MONDAY, 7), durationSeconds: 999, distanceMeters: 1000 }),
    act("5", "watch", { day: addDays(MONDAY, -1), durationSeconds: 999, distanceMeters: 1000 }),
  ];
  it("sums sessions, seconds and metres per sport inside Monday-Sunday only", () => {
    expect(value(weeklyVolume(week, MONDAY))).toEqual([
      { sport: "calisthenics", sessions: 1, seconds: 3600, meters: 0, sessionsWithDistance: 0 },
      { sport: "running", sessions: 2, seconds: 4800, meters: 15200, sessionsWithDistance: 2 },
    ]);
  });
  it("filters by sport", () => {
    expect(value(weeklyVolume(week, MONDAY, "Running"))).toHaveLength(1);
    expect(value(weeklyVolume(week, MONDAY, "swimming"))).toEqual([]);
  });
  it("an empty week is an empty list", () => {
    expect(value(weeklyVolume([], MONDAY))).toEqual([]);
  });
  it("rejects a non-Monday and an invalid day", () => {
    expect(weeklyVolume(week, addDays(MONDAY, 1))).toEqual({ ok: false, error: "not-monday" });
    expect(weeklyVolume(week, "nope" as IsoDate)).toEqual({ ok: false, error: "invalid-day" });
  });
  it("volumeByWeek returns one entry per Monday, empty weeks included", () => {
    const r = value(volumeByWeek(week, addDays(MONDAY, -7), addDays(MONDAY, 14)));
    expect(r.map((w) => w.monday)).toEqual(["2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09"]);
    expect(r[0]?.sports[0]?.sessions).toBe(1);
    expect(r[1]?.sports).toHaveLength(2);
    expect(r[3]?.sports).toEqual([]);
  });
  it("volumeByWeek rejects reversed, off-Monday and huge ranges", () => {
    expect(volumeByWeek(week, addDays(MONDAY, 7), MONDAY)).toEqual({ ok: false, error: "invalid-range" });
    expect(volumeByWeek(week, MONDAY, addDays(MONDAY, 8))).toEqual({ ok: false, error: "not-monday" });
    expect(volumeByWeek(week, MONDAY, addDays(MONDAY, 7 * 2000))).toEqual({ ok: false, error: "range-too-long" });
  });
});

describe("weekly kilometre goal", () => {
  const runs = [
    act("1", "watch", { day: MONDAY, distanceMeters: 12000 }),
    act("2", "watch", { day: addDays(MONDAY, 3), distanceMeters: 20200 }),
    act("3", "watch", { day: addDays(MONDAY, 5), distanceMeters: 10000 }),
    act("4", "watch", { day: addDays(MONDAY, 5), sport: "cycling", distanceMeters: 40000 }),
  ];
  it("42.2 km against a goal of 50 is 0.844 with 7.8 km to go", () => {
    const p = value(weeklyKmProgress(runs, MONDAY, 50, "running"));
    expect(p.km).toBeCloseTo(42.2, 10);
    expect(p.fraction).toBeCloseTo(0.844, 10);
    expect(p.remainingKm).toBeCloseTo(7.8, 10);
  });
  it("without a sport every distance counts", () => {
    expect(value(weeklyKmProgress(runs, MONDAY, 100)).km).toBeCloseTo(82.2, 10);
  });
  it("exceeding the goal clamps the fraction to 1 and the remainder to 0", () => {
    const p = value(weeklyKmProgress(runs, MONDAY, 30, "running"));
    expect(p.fraction).toBe(1);
    expect(p.remainingKm).toBe(0);
  });
  it("an empty week is 0 of the goal", () => {
    expect(value(weeklyKmProgress([], MONDAY, 50))).toEqual({ km: 0, fraction: 0, remainingKm: 50 });
  });
  it("rejects a hostile goal and a non-Monday", () => {
    for (const goal of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(weeklyKmProgress(runs, MONDAY, goal)).toEqual({ ok: false, error: "invalid-goal" });
    }
    expect(weeklyKmProgress(runs, addDays(MONDAY, 2), 50)).toEqual({ ok: false, error: "not-monday" });
  });
  it("history applies the goal in force at the time, not the current one", () => {
    const history = value(
      weeklyKmHistory(
        runs,
        [
          { from: addDays(MONDAY, 7), goalKm: 60 },
          { from: day("2026-10-01"), goalKm: 40 },
        ],
        addDays(MONDAY, -7),
        addDays(MONDAY, 7),
        "running",
      ),
    );
    expect(history.map((w) => w.goalKm)).toEqual([40, 40, 60]);
    expect(history[1]?.fraction).toBe(1);
    expect(history[1]?.remainingKm).toBe(0);
    expect(history[0]).toEqual({ monday: "2026-10-19", km: 0, goalKm: 40, fraction: 0, remainingKm: 40 });
  });
  it("history before any goal has null goal data, never zero", () => {
    const history = value(weeklyKmHistory(runs, [{ from: addDays(MONDAY, 7), goalKm: 50 }], MONDAY, MONDAY));
    expect(history[0]).toMatchObject({ goalKm: null, fraction: null, remainingKm: null });
  });
  it("history rejects a hostile goal", () => {
    expect(weeklyKmHistory(runs, [{ from: MONDAY, goalKm: -1 }], MONDAY, MONDAY)).toEqual({ ok: false, error: "invalid-goal" });
  });
  it("property: fraction is always within [0, 1] and remaining never negative", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 100000, noNaN: true }), { maxLength: 8 }),
        fc.double({ min: 0.1, max: 500, noNaN: true }),
        (distances, goal) => {
          const input = distances.map((d, i) => act(String(i), "watch", { distanceMeters: d }));
          const p = value(weeklyKmProgress(input, MONDAY, goal));
          expect(p.fraction).toBeGreaterThanOrEqual(0);
          expect(p.fraction).toBeLessThanOrEqual(1);
          expect(p.remainingKm).toBeGreaterThanOrEqual(0);
        },
      ),
    );
  });
});
