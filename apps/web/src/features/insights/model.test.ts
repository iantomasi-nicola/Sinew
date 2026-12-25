import type { DayValue, IsoDate, SorenessDay, WorkoutSession } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import type { Entry } from "../training/log";
import { addDays } from "@sinew/domain";
import type { BodyData } from "../progress/data";
import { chartMode, chartPoints, compareMeasure, firstRecordedDay, shortNightsIn, sorenessInsight, strengthInsight, trainingInsight, weekdayMeans, YEAR_SHIFT, yearEarlierFits } from "./model";

// Synthetic values; every expected number is worked out by hand. The period ends on Sunday 6 December 2026.
const d = (s: string): IsoDate => s as IsoDate;
const to = d("2026-12-06");
const v = (day: string, value: number | null): DayValue => ({ day: d(day), value });
const run = (id: string, day: string, minutes: number, meters?: number): Entry => ({ kind: "activity", id, day: d(day), minute: 0, sport: "running", source: "manual", seconds: minutes * 60, meters });
const live = (id: string, day: string, minutes: number): Entry => ({ kind: "session", id, day: d(day), minute: 0, title: undefined, seconds: minutes * 60, setsDone: 0, setsTotal: 0 });

describe("compareMeasure", () => {
  it("gives a difference only when both weeks have three recorded days", () => {
    const now = [v("2026-12-01", 70), v("2026-12-03", 71), v("2026-12-06", 72)];
    const two = [v("2026-11-24", 73), v("2026-11-25", 75)];
    expect(compareMeasure("weight", [...now, ...two], to, 7)).toMatchObject({ comparable: false, difference: null, current: { mean: 71, recordedDays: 3 }, previous: { mean: 74, recordedDays: 2 } });
    expect(compareMeasure("weight", [...now, ...two, v("2026-11-29", 74)], to, 7)).toMatchObject({ comparable: true, difference: -3 });
  });
  it("uses the registered mean for rMSSD (40, 50, 80 → 54.288) and none with two mornings; another method keeps the plain mean", () => {
    const three = [v("2026-12-01", 40), v("2026-12-03", 50), v("2026-12-06", 80)];
    expect(compareMeasure("hrvRmssd", three, to, 7).current.mean).toBeCloseTo(54.2884, 4);
    expect(compareMeasure("hrvRmssd", three.slice(0, 2), to, 7).current).toEqual({ mean: null, recordedDays: 2, days: 7 });
    expect(compareMeasure("hrvUnspecified", three, to, 7).current.mean).toBeCloseTo(170 / 3, 10);
  });
});

describe("chartPoints", () => {
  it("lays the week before over this one and keeps a missing day missing", () => {
    const p = chartPoints("weight", [v("2026-11-30", 70), v("2026-11-23", 69), v("2026-12-06", 71)], to, 7);
    expect(p.current.map((x) => x.y)).toEqual([70, null, null, null, null, null, 71]);
    expect(p.previous[0]).toEqual({ x: "2026-11-30", y: 69 });
    expect(p.previous.map((x) => x.x)).toEqual(p.current.map((x) => x.x));
  });
  it("shows the mean of the seven days ending each day over four weeks", () => {
    // 1, 3 and 5 December: 70, 71, 75 → 72 on the 5th and the 6th; on the 4th only two days are recorded.
    const p = chartPoints("weight", [v("2026-12-01", 70), v("2026-12-03", 71), v("2026-12-05", 75)], to, 28);
    expect(p.current).toHaveLength(28);
    expect(p.current.slice(-3).map((x) => x.y)).toEqual([null, 72, 72]);
  });
  it("shows week means over twelve weeks, and none for a week with two days", () => {
    const p = chartPoints("weight", [v("2026-12-01", 70), v("2026-12-02", 71), v("2026-12-03", 75), v("2026-11-24", 60), v("2026-11-25", 60)], to, 84);
    expect(p.current).toHaveLength(12);
    expect(p.current.at(-1)).toEqual({ x: "2026-12-06", y: 72 });
    expect(p.current.at(-2)).toEqual({ x: "2026-11-29", y: null });
    expect(p.current[0]?.x).toBe("2026-09-20");
  });
});

describe("shortNightsIn", () => {
  it("counts recorded nights only, period by period", () => {
    const r = shortNightsIn([v("2026-12-06", 400), v("2026-12-05", 420), v("2026-12-04", null), v("2026-11-29", 300)], to, 7);
    expect(r.current).toMatchObject({ short: 1, recorded: 2 });
    expect(r.previous).toMatchObject({ short: 1, recorded: 1 });
    expect(shortNightsIn([], to, 7).current).toBeNull();
  });
});

describe("weekdayMeans", () => {
  it("averages a weekday recorded at least twice in four weeks, and has none for a single week", () => {
    const mondays = [v("2026-11-30", 2000), v("2026-11-23", 2400), v("2026-12-01", 9999)];
    const means = weekdayMeans(mondays, to, 28);
    expect(means?.[0]).toEqual({ weekday: 0, mean: 2200 });
    expect(means?.[1]).toEqual({ weekday: 1, mean: null });
    expect(weekdayMeans(mondays, to, 7)).toBeNull();
  });
});

describe("trainingInsight", () => {
  it("does not compare with a period the log does not cover", () => {
    const r = trainingInsight([run("a", "2026-12-01", 30, 5000), run("b", "2026-11-26", 40)], to, 7);
    expect(r?.current).toEqual({ sessions: 1, seconds: 1800, meters: 5000 });
    expect(r?.previous).toBeNull();
  });
  it("adds up both periods and each sport once the log covers them; no distance is not 0 metres", () => {
    const r = trainingInsight([run("a", "2026-12-01", 30, 5000), live("s", "2026-12-02", 45), run("b", "2026-11-26", 40), run("old", "2026-11-01", 60)], to, 7);
    expect(r?.current).toEqual({ sessions: 2, seconds: 4500, meters: 5000 });
    expect(r?.previous).toEqual({ sessions: 1, seconds: 2400, meters: null });
    expect(r?.sports.map((s) => [s.sport, s.current.seconds, s.previous?.seconds])).toEqual([[null, 2700, 0], ["running", 1800, 2400]]);
    expect(r?.buckets.map((b) => b.seconds)).toEqual([0, 1800, 2700, 0, 0, 0, 0]);
  });
  it("leaves the time before the first session unknown, not zero", () => {
    const r = trainingInsight([run("a", "2026-12-03", 30)], to, 7);
    expect(r?.buckets.map((b) => b.seconds)).toEqual([null, null, null, 1800, 0, 0, 0]);
    expect(trainingInsight([], to, 7)).toBeNull();
  });
});

describe("sorenessInsight", () => {
  it("counts sore days over the days answered", () => {
    const day = (s: string, groups: SorenessDay["groups"]): SorenessDay => ({ id: s, day: d(s), groups, groupsKnown: true });
    const r = sorenessInsight([day("2026-12-06", { calves: 1 }), day("2026-12-05", {}), day("2026-11-28", { glutes: 2, calves: 3 })], to, 7);
    expect(r).toEqual({ recordedDays: 2, previousRecordedDays: 1, rows: [{ group: "calves", current: 1, previous: 1 }, { group: "glutes", current: 0, previous: 1 }] });
    expect(sorenessInsight([], to, 7)).toBeNull();
  });

  it("does not count a day that only has an old overall reading as an answered day", () => {
    const old: SorenessDay = { id: "x", day: d("2026-12-06"), groups: {}, groupsKnown: false, overall: 6 };
    expect(sorenessInsight([old], to, 7)).toBeNull();
  });
});


describe("a period of any length", () => {
  it("draws up to 14 days day by day, up to 42 as 7-day means, and longer ones by week", () => {
    expect([1, 7, 14, 15, 28, 42, 43, 84, 180].map(chartMode)).toEqual(["day", "day", "day", "rolling", "rolling", "rolling", "week", "week", "week"]);
  });
  it("lays 10 days over the 10 before, each day on its own date", () => {
    const p = chartPoints("weight", [v("2026-12-06", 71), v("2026-11-17", 69)], to, 10);
    expect(p.current).toHaveLength(10);
    expect(p.current[0]?.x).toBe("2026-11-27");
    expect(p.previous[0]).toEqual({ x: "2026-11-27", y: 69 });
    expect(p.current.at(-1)).toEqual({ x: "2026-12-06", y: 71 });
  });
  it("ends the weeks of a 50-day period on its last day and drops the days left over at the start", () => {
    const p = chartPoints("weight", [], to, 50);
    expect(p.current).toHaveLength(7);
    expect(p.current.at(-1)?.x).toBe("2026-12-06");
    expect(p.current[0]?.x).toBe("2026-10-25");
  });
  it("compares with the same dates 52 weeks earlier, and says nothing where the diary does not reach", () => {
    const now = [v("2026-12-01", 70), v("2026-12-03", 71), v("2026-12-06", 72)];
    expect(compareMeasure("weight", now, to, 7).lastYear).toMatchObject({ recordedDays: 0, comparable: false, difference: null });
    // 364 days before 6 Dec 2026 is 7 Dec 2025, so the week is 1–7 Dec 2025 (same weekdays).
    const before = [v("2025-12-02", 74), v("2025-12-04", 75), v("2025-12-07", 76)];
    expect(compareMeasure("weight", [...now, ...before], to, 7).lastYear).toMatchObject({ recordedDays: 3, comparable: true, difference: 71 - 75, mean: 75 });
    expect(chartPoints("weight", before, to, 7).lastYear.map((x) => x.x)).toEqual(chartPoints("weight", before, to, 7).current.map((x) => x.x));
  });
  it("counts the training of the same dates a year earlier only when the log reaches back (its first entry is not later than the start of that window)", () => {
    const entries = [run("a", "2026-12-02", 60), run("b", "2025-12-03", 30), run("c", "2025-12-05", 45), run("z", "2025-11-20", 10)];
    expect(trainingInsight(entries, to, 7)?.lastYear).toEqual({ sessions: 2, seconds: 75 * 60, meters: null });
    expect(trainingInsight([run("a", "2026-12-02", 60)], to, 7)?.lastYear).toBeNull();
  });
});

describe("periods longer than half a year", () => {
  // Independent route: the days of the window a year earlier and of the period before, listed one by one, and whether they share a day.
  const window = (end: IsoDate, days: number): Set<string> => new Set(Array.from({ length: days }, (_, i) => addDays(end, -i)));
  const overlap = (days: number): boolean => {
    const year = window(addDays(to, -YEAR_SHIFT), days);
    return [...window(addDays(to, -days), days)].some((x) => year.has(x));
  };
  it("shows the year earlier exactly while its days do not repeat the period before (182 days at most)", () => {
    for (const days of [7, 84, 180, 182, 183, 200, 364]) expect(yearEarlierFits(days), String(days)).toBe(!overlap(days));
    expect(overlap(182)).toBe(false);
    expect(overlap(183)).toBe(true);
  });
  it("compares a 196-day period only with the same dates 364 days earlier, never with the 196 days right before, and shows no second year line", () => {
    // Independent route: every day of both windows listed by hand. Now: 70 + (i mod 3) over the 196 days ending 6 Dec 2026 (mean 70 + 195/196);
    // the same dates a year earlier: 80 every day. The days between the two windows hold 999 and must not be touched.
    const values: DayValue[] = [];
    for (let i = 0; i < 196; i += 1) values.push(v(addDays(to, -i), 70 + (i % 3)), v(addDays(to, -364 - i), 80));
    for (let i = 196; i < 364; i += 1) values.push(v(addDays(to, -i), 999));
    const c = compareMeasure("weight", values, to, 196);
    expect(c.current.mean).toBeCloseTo(70 + 195 / 196, 10);
    expect(c.previous).toMatchObject({ mean: 80, recordedDays: 196, days: 196 });
    expect(c.comparable).toBe(true);
    expect(c.difference).toBeCloseTo(70 + 195 / 196 - 80, 10);
    expect(c.lastYear).toMatchObject({ recordedDays: 0, mean: null, comparable: false, difference: null });
    const chart = chartPoints("weight", values, to, 196);
    expect(chart.lastYear).toEqual([]);
    expect(chart.previous).toHaveLength(28);
    expect(chart.previous.map((x) => x.x)).toEqual(chart.current.map((x) => x.x));
    expect(chart.previous.every((x) => x.y === 80)).toBe(true);
  });
  it("gives no number, and no difference, when the diary does not reach back 364 days", () => {
    const only = [v("2026-12-01", 70), v("2026-12-02", 71), v("2026-12-03", 72)];
    expect(compareMeasure("weight", only, to, 200).previous).toMatchObject({ mean: null, recordedDays: 0 });
    expect(compareMeasure("weight", only, to, 200).difference).toBeNull();
  });
  it("uses the window 364 days earlier for the training of a 200-day period, once the log reaches back to its start", () => {
    // Window a year earlier: 200 days ending 7 Dec 2025, so from 22 May 2025. The session of 31 Mar 2026 lies between the two windows and counts nowhere.
    const entries = [run("old", "2025-05-01", 10), run("y", "2025-12-03", 30), run("mid", "2026-03-31", 45), run("n", "2026-12-02", 60)];
    const t = trainingInsight(entries, to, 200);
    expect(t?.lastYear).toBeNull();
    expect(t?.previous).toEqual({ sessions: 1, seconds: 30 * 60, meters: null });
    expect(t?.current).toEqual({ sessions: 1, seconds: 60 * 60, meters: null });
    // A log that starts after that window says «not covered», it does not guess.
    expect(trainingInsight(entries.slice(1), to, 200)?.previous).toBeNull();
  });
  it("reads where the diary of a measure starts", () => {
    expect(firstRecordedDay([v("2026-12-03", null), v("2026-12-01", 70), v("2026-11-20", 71)])).toBe("2026-11-20");
    expect(firstRecordedDay([v("2026-12-03", null)])).toBeNull();
  });
});

describe("strength a year earlier (SNW-4400)", () => {
  const DAY = 86_400_000;
  const end = Date.UTC(2026, 11, 6, 23, 59, 59, 999);
  const lifted = (id: string, atMs: number, sets: readonly (readonly [number, number])[]): WorkoutSession => {
    const list = sets.map(([reps, loadKg], i) => ({ phase: { index: i, kind: "set" as const, label: "Squat", setNumber: i + 1 }, outcome: "done" as const, result: { reps, loadKg } }));
    return { id, startedAtMs: atMs, finishedAtMs: atMs + 1000, activeSeconds: 1, totalSeconds: 1, pausedSeconds: 0, restSeconds: 0, pauses: [], closeReason: "completed", sets: list, counts: { done: list.length, skipped: 0, partial: 0, notDone: 0 } };
  };
  const body = (sessions: readonly WorkoutSession[]): BodyData => ({ sessions }) as unknown as BodyData;
  it("counts the sets and the volume of the same week 364 days earlier, worked out by hand (5×100 + 5×100 = 1000 kg; now 8×50 = 400 kg)", () => {
    const sessions = [lifted("old", end - 380 * DAY, [[5, 100]]), lifted("y", end - 364 * DAY - 2 * DAY, [[5, 100], [5, 100]]), lifted("b", end - 9 * DAY, [[3, 60]]), lifted("n", end - 2 * DAY, [[8, 50]])];
    const insight = strengthInsight(body(sessions), 7, end);
    expect(insight?.current).toMatchObject({ sets: 1, volumeKg: 400 });
    expect(insight?.previous).toMatchObject({ sets: 1, volumeKg: 180 });
    expect(insight?.lastYear).toMatchObject({ sets: 2, volumeKg: 1000 });
  });
  it("says nothing where the sessions do not reach back a year, and for a period over 182 days", () => {
    const recent = [lifted("b", end - 9 * DAY, [[3, 60]]), lifted("n", end - 2 * DAY, [[8, 50]])];
    expect(strengthInsight(body(recent), 7, end)?.lastYear).toBeNull();
    const long = [lifted("old", end - 600 * DAY, [[5, 100]]), lifted("n", end - 2 * DAY, [[8, 50]])];
    expect(strengthInsight(body(long), 200, end)?.lastYear).toBeNull();
  });
});
