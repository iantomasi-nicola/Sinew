import { createActivity, isIsoDate, parseScript, type Activity, type IsoDate, type WorkoutSession } from "@sinew/domain";
import { apply, start, toSavedSession } from "@sinew/domain/live-workout";
import { describe, expect, it } from "vitest";
import { buildLog, entriesCsv, filterEntries, sportsOf, weekSummary } from "./log";

/*
  Local noon of Monday 2 Nov 2026 is when the live session starts, so its day does not depend on the machine's time zone.
    session  "3x8 squat 60kg": the first set done (8 x 60 kg), then finish after 60 s  -> 60 s, 1 set of 3 done
    A1  manual, Monday 10:00, 3600 s, 10 km running      A2  intervals, Monday 10:05, 3000 s, running: the SAME session (3000 s overlap >= half of 3000 s)
    A3  Sunday 1 Nov, 1800 s, no distance
*/

const NOON = new Date(2026, 10, 2, 12, 0, 0).getTime();
const day = (text: string): IsoDate => {
  if (!isIsoDate(text)) throw new Error("day");
  return text;
};
const MON = day("2026-11-02");

function session(): WorkoutSession {
  const parsed = parseScript("3x8 squat 60kg");
  if (!parsed.ok) throw new Error("script");
  const started = start(parsed.value, NOON, { sessionId: "11111111-1111-4111-8111-111111111111" });
  if (!started.ok) throw new Error("start");
  let state = started.value;
  for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps: 8, loadKg: 60 }], [60, { type: "finish" }]] as const) {
    const next = apply(state, event, NOON + dt * 1000);
    if (!next.ok) throw new Error("apply");
    state = next.value;
  }
  const saved = toSavedSession(state);
  if (!saved.ok) throw new Error("save");
  return saved.value;
}

function activity(input: Omit<Activity, "source"> & { readonly source: Activity["source"] }): Activity {
  const made = createActivity(input);
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const A1 = activity({ id: "a1", source: "manual", sport: "running", day: MON, startMinute: 600, durationSeconds: 3600, distanceMeters: 10000 });
const A2 = activity({ id: "a2", source: "intervals", sport: "running", day: MON, startMinute: 605, durationSeconds: 3000 });
const A3 = activity({ id: "a3", source: "intervals", sport: "running", day: day("2026-11-01"), durationSeconds: 1800 });

describe("the log", () => {
  it("is one list, newest first; the same session from two sources shows once and the hidden one is counted", () => {
    const log = buildLog([session()], [A1, A2, A3]);
    expect(log.hidden).toBe(1);
    expect(log.entries.map((e) => `${e.kind}:${e.id.slice(0, 2)}`)).toEqual(["session:11", "activity:a1", "activity:a3"]);
  });

  it("keeps the source the person trusts most: what was typed beats intervals.icu", () => {
    const log = buildLog([], [A2, A1]);
    expect(log.entries.map((e) => e.id)).toEqual(["a1"]);
  });

  it("a session says how many of its sets were done: 1 of 3", () => {
    const first = buildLog([session()], []).entries[0];
    expect(first).toMatchObject({ kind: "session", seconds: 60, setsDone: 1, setsTotal: 3, day: MON });
  });

  it("without a start time two recordings stay distinct (nothing is merged on a guess)", () => {
    const noStart = activity({ id: "x", source: "watch", sport: "running", day: MON, durationSeconds: 3000 });
    expect(buildLog([], [A1, noStart]).hidden).toBe(0);
  });
});

describe("the week", () => {
  it("counts the sessions, the time and the distance of Monday to Sunday: 2 sessions, 3660 s, 10 km", () => {
    const log = buildLog([session()], [A1, A2, A3]);
    expect(weekSummary(log, MON)).toEqual({ sessions: 2, seconds: 3660, meters: 10000 });
  });

  it("the distance is unknown, not 0, when no session of the week has one", () => {
    const log = buildLog([], [A2]);
    expect(weekSummary(log, MON)).toEqual({ sessions: 1, seconds: 3000, meters: null });
  });

  it("SNW-5602: the guided session and the watch recording of the same moment count once, like the load does", () => {
    const watch = activity({ id: "w1", source: "watch", sport: "strength", day: MON, startMinute: 720, durationSeconds: 60 });
    expect(weekSummary(buildLog([session()], [watch]), MON)).toEqual({ sessions: 1, seconds: 60, meters: null });
  });

  it("SNW-5602: the distance of a recording that a guided session replaces is not lost", () => {
    const run = activity({ id: "r1", source: "intervals", sport: "running", day: MON, startMinute: 720, durationSeconds: 60, distanceMeters: 400 });
    expect(weekSummary(buildLog([session()], [run]), MON)).toEqual({ sessions: 1, seconds: 60, meters: 400 });
  });

  it("an empty week is zero sessions and no distance", () => {
    expect(weekSummary(buildLog([], []), MON)).toEqual({ sessions: 0, seconds: 0, meters: null });
  });
});

describe("filters and export (SNW-449)", () => {
  const cycling = activity({ id: "c1", source: "watch", sport: "cycling", day: day("2026-09-01"), startMinute: 480, durationSeconds: 5400, distanceMeters: 30500 });
  const log = buildLog([session()], [A1, A3, cycling]);

  it("lists the sports present, the guided sessions apart, without repeating", () => {
    expect(sportsOf(log.entries)).toEqual({ activities: ["cycling", "running"], live: true });
  });

  it("filters by sport, by guided sessions only and by period counted back from today", () => {
    expect(filterEntries(log.entries, { sport: "running", since: null }).map((e) => e.id)).toEqual(["a1", "a3"]);
    expect(filterEntries(log.entries, { sport: "live", since: null }).map((e) => e.kind)).toEqual(["session"]);
    expect(filterEntries(log.entries, { sport: null, since: day("2026-10-05") }).map((e) => e.id.slice(0, 2))).toEqual(["11", "a1", "a3"]);
    expect(filterEntries(log.entries, { sport: "cycling", since: day("2026-10-05") })).toEqual([]);
  });

  it("exports what is shown as CSV with an unknown distance left empty, never 0, and quotes written correctly", () => {
    const quoted = activity({ id: "q", source: "manual", sport: 'trail "pro", dawn', day: MON, durationSeconds: 60 });
    const csv = entriesCsv(buildLog([], [quoted, cycling]).entries);
    expect(csv.split("\n")).toEqual([
      "day,kind,sport_or_title,source,seconds,meters",
      '2026-11-02,activity,"trail ""pro"", dawn",manual,60,',
      "2026-09-01,activity,cycling,watch,5400,30500",
    ]);
  });
});
