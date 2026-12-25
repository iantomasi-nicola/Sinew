import { describe, expect, it } from "vitest";
import type { Activity } from "./activities";
import { isIsoDate, type IsoDate } from "./calendar";
import { enduranceStats } from "./endurancestats";

const d = (text: string): IsoDate => {
  if (!isIsoDate(text)) throw new Error(text);
  return text;
};
const run = (id: string, day: string, durationSeconds: number, distanceMeters?: number, sport = "running"): Activity =>
  ({ id, source: "watch", sport, day: d(day), durationSeconds, ...(distanceMeters === undefined ? {} : { distanceMeters }) }) as Activity;

describe("enduranceStats", () => {
  const today = d("2026-12-24");
  it("pace is total time over total distance (a long run weighs more), (by hand)", () => {
    // 5100 s over 15 km = 340 s/km; the mean of the two paces (360, 300) would be 330: not the same.
    const stats = enduranceStats([run("a", "2026-12-20", 3600, 10_000), run("b", "2026-12-22", 1500, 5_000)], 1, today);
    expect(stats.total).toMatchObject({ sessions: 2, seconds: 5100, meters: 15_000, sessionsWithDistance: 2, paceSecondsPerKm: 340 });
  });
  it("a session without distance counts for time but not for distance or pace; with none, distance and pace are null (not 0)", () => {
    const some = enduranceStats([run("a", "2026-12-20", 3600, 10_000), run("b", "2026-12-21", 1800)], 1, today);
    expect(some.total).toMatchObject({ sessions: 2, seconds: 5400, meters: 10_000, sessionsWithDistance: 1, paceSecondsPerKm: 360 });
    const none = enduranceStats([run("a", "2026-12-21", 1800)], 1, today);
    expect(none.total).toMatchObject({ meters: null, paceSecondsPerKm: null, sessions: 1 });
  });
  it("the window is weeks × 7 days ending today; the day before it and tomorrow are out", () => {
    const items = [run("in", "2026-12-18", 600, 1000), run("edge", "2026-12-17", 600, 1000), run("out", "2026-12-16", 600, 1000), run("future", "2026-12-25", 600, 1000)];
    expect(enduranceStats(items, 1, today).total.sessions).toBe(1);
    expect(enduranceStats(items, 2, today).total.sessions).toBe(3);
  });
  it("groups by sport ignoring case, most time first, and leaves strength out", () => {
    const stats = enduranceStats([run("a", "2026-12-20", 3600, 10_000, "Running"), run("b", "2026-12-21", 7200, 40_000, "cycling"), run("c", "2026-12-21", 3000, undefined, "running"), run("d", "2026-12-21", 3000, undefined, "strength")], 4, today);
    expect(stats.sports.map((s) => [s.sport, s.sessions])).toEqual([["cycling", 1], ["Running", 2]]);
    expect(stats.total.sessions).toBe(3);
  });
  it("is empty without activities", () => {
    expect(enduranceStats([], 12, today)).toEqual({ total: { sessions: 0, seconds: 0, meters: null, sessionsWithDistance: 0, paceSecondsPerKm: null }, sports: [] });
  });
});
