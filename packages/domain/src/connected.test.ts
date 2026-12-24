import { describe, expect, it } from "vitest";
import { createActivity, type Activity } from "./activities";
import { createGear, createGearUse, gearUsage, suggestUses, type Gear, type GearUse } from "./gear";
import { downsample, cleanHeartRate, seriesStats, splits } from "./streams";
import { rainClass, roundCoordinate, sessionWeather, type ForecastHour } from "./weather";
import type { IsoDate } from "./calendar";

const day = (s: string): IsoDate => s as IsoDate;
const act = (id: string, d: string, sport: string, meters?: number, seconds = 3600): Activity => {
  const made = createActivity({ id, source: "manual", sport, day: day(d), durationSeconds: seconds, ...(meters === undefined ? {} : { distanceMeters: meters }) });
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const gear = (input: Parameters<typeof createGear>[0]): Gear => {
  const made = createGear(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
};
const use = (activityId: string, gearId: string): GearUse => ({ id: `${activityId}:${gearId}`, activityId, gearId });

describe("gear", () => {
  it("validates", () => {
    expect(createGear({ id: "g", name: " ", kind: "shoes" })).toEqual({ ok: false, error: "invalid-name" });
    expect(createGear({ id: "g", name: "A", kind: "boat" })).toEqual({ ok: false, error: "invalid-kind" });
    expect(createGear({ id: "g", name: "A", kind: "shoes", limitMeters: 0 })).toEqual({ ok: false, error: "invalid-limit" });
    expect(createGear({ id: "g", name: "A", kind: "shoes", startMeters: -1 })).toEqual({ ok: false, error: "invalid-start-meters" });
    expect(createGear({ id: "g", name: "A", kind: "shoes", since: "2026-02-30" })).toEqual({ ok: false, error: "invalid-day" });
    expect(createGear({ id: "g", name: "A", kind: "shoes", since: "2026-05-01", retiredOn: "2026-04-01" })).toEqual({ ok: false, error: "retired-before-start" });
    expect(createGearUse({ id: "x", activityId: "", gearId: "g" })).toEqual({ ok: false, error: "invalid-activity" });
  });
  it("adds start, linked sessions and keeps unknown distance unknown; declared limit only", () => {
    const g = gear({ id: "g", name: "Pegasus", kind: "shoes", startMeters: 100_000, limitMeters: 600_000 });
    const acts = [act("a", "2026-10-01", "run", 10_000), act("b", "2026-10-03", "run", 5_500, 1800), act("c", "2026-10-05", "run"), act("d", "2026-10-06", "run", 99_000)];
    const u = gearUsage(g, [use("a", "g"), use("b", "g"), use("c", "g"), use("zzz", "g")], acts);
    expect(u).toMatchObject({ meters: 115_500, seconds: 3600 + 1800 + 3600, sessions: 3, withoutDistance: 1, lastDay: "2026-10-05" });
    expect(u.distanceLimit).toEqual({ limit: 600_000, used: 115_500, remaining: 484_500, ratio: 115_500 / 600_000, reached: false });
    expect(u.timeLimit).toBeUndefined();
    expect(gearUsage(gear({ id: "h", name: "H", kind: "bike", limitMeters: 1000 }), [use("a", "h")], acts).distanceLimit).toMatchObject({ reached: true, remaining: 0 });
  });
  it("proposes only unambiguous, unlinked, in-period uses", () => {
    const a = gear({ id: "a", name: "A", kind: "shoes", sports: ["Run"], since: "2026-10-02" });
    const b = gear({ id: "b", name: "B", kind: "shoes", sports: ["run"], retiredOn: "2026-10-01" });
    const w = gear({ id: "w", name: "Watch", kind: "watch", sports: ["run"] });
    const acts = [act("1", "2026-10-01", "run"), act("2", "2026-10-03", "Run"), act("3", "2026-10-03", "swim")];
    const got = suggestUses([a, b, w], [], acts).map((p) => `${p.activity.id}:${p.gear.id}`).sort();
    // day 1: A not yet in use, B active -> B; watch always. day 3: only A (B retired) + watch.
    expect(got).toEqual(["1:b", "1:w", "2:a", "2:w"]);
    // ambiguity: two shoes for the same day -> none of that kind
    expect(suggestUses([a, gear({ id: "c", name: "C", kind: "shoes", sports: ["run"] })], [], [acts[1] as Activity])).toEqual([]);
    // already linked kind -> nothing
    expect(suggestUses([a], [use("2", "a")], [acts[1] as Activity])).toEqual([]);
  });
});

describe("streams", () => {
  it("downsample keeps means and gaps", () => {
    expect(downsample([1, 3, 5, 7], 2)).toEqual([2, 6]);
    expect(downsample([null, null, 4, 6], 2)).toEqual([null, 5]);
    expect(downsample([1, 2], 5)).toEqual([1, 2]);
    expect(downsample([1, 2, 3, 4, 5], 2)).toEqual([1.5, 4]);
  });
  it("heart rate gaps and stats", () => {
    expect(cleanHeartRate([0, 120, 300, null, 150])).toEqual([null, 120, null, null, 150]);
    expect(seriesStats([null, 100, 140])).toEqual({ mean: 120, max: 140, min: 100, samples: 2 });
    expect(seriesStats([null])).toBeNull();
  });
  it("splits: constant 3 m/s gives 333.33 s/km two ways, with a partial last km", () => {
    const time = Array.from({ length: 2501 }, (_, i) => i);
    const distance = time.map((t) => t * 3);
    const s = splits(time, distance);
    expect(s).toHaveLength(8);
    for (const x of s.slice(0, 7)) expect(x.secondsPerKm).toBeCloseTo(1000 / 3, 6);
    expect(s[7]).toMatchObject({ partial: true });
    expect(s[7]?.meters).toBeCloseTo(7500 - 7000, 6);
    // total time of splits = total time
    expect(s.reduce((n, x) => n + x.seconds, 0)).toBeCloseTo(2500, 6);
  });
  it("splits interpolate inside a long step and refuse decreasing data", () => {
    // two points only: 0 m at 0 s, 2000 m at 600 s -> two km of 300 s
    expect(splits([0, 600], [0, 2000]).map((x) => x.seconds)).toEqual([300, 300]);
    expect(splits([0, 10, 5], [0, 10, 20])).toEqual([]);
    expect(splits([0, 1], [0])).toEqual([]);
    expect(splits([0, null, 4], [0, 1, 4000]).map((x) => x.partial)).toEqual([false, false, false, false]);
  });
});

describe("weather", () => {
  const h = (time: string, over: Partial<ForecastHour> = {}): ForecastHour => ({ time, temperatureC: 10, apparentC: 8, rainProbability: 10, rainMm: 0, windKmh: 12, gustKmh: 20, ...over });
  it("classes rain by the AMS hourly limits", () => {
    expect([0, 0.09, 0.1, 2.5, 2.6, 7.6, 7.7].map(rainClass)).toEqual(["dry", "dry", "light", "light", "moderate", "moderate", "heavy"]);
  });
  it("summarises the hours a session overlaps, not those it only touches", () => {
    const hours = [h("2026-10-05T06:00"), h("2026-10-05T07:00", { temperatureC: 12, rainMm: 3, rainProbability: 60, windKmh: 25 }), h("2026-10-05T08:00", { temperatureC: 14, rainMm: null, rainProbability: null })];
    const w = sessionWeather(hours, day("2026-10-05"), 6 * 60 + 30, 60 * 60);
    expect(w).toMatchObject({ hours: 2, rainProbabilityMax: 60, rainTotalMm: 3, rainPeakMmPerHour: 3, rain: "moderate", windMaxKmh: 25 });
    expect(w?.temperatureC).toEqual({ min: 10, max: 12 });
    // ends exactly at 08:00 -> the 08:00 hour is not covered
    expect(sessionWeather(hours, day("2026-10-05"), 7 * 60, 3600)?.hours).toBe(1);
    expect(sessionWeather(hours, day("2026-10-06"), 7 * 60, 3600)).toBeNull();
    expect(sessionWeather(hours, day("2026-10-05"), 8 * 60, 1800)?.rain).toBeNull();
    expect(sessionWeather(hours, day("2026-10-05"), 8 * 60, 1800)?.rainTotalMm).toBeNull();
    expect(sessionWeather(hours, day("2026-10-05"), 2000, 60)).toBeNull();
  });
  it("rounds coordinates to two decimals, also negative", () => {
    expect(roundCoordinate(45.46427)).toBe(45.46);
    expect(roundCoordinate(45.4650001)).toBe(45.47);
    expect(roundCoordinate(-9.18951)).toBe(-9.19);
    expect(roundCoordinate(-9.184)).toBe(-9.18);
  });
});
