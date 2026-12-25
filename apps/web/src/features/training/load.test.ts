import { type Activity, type WorkoutSession } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { MON, NOON, uuid } from "../../test-support/kitchen";
import { loadSessions } from "./load";

/* Synthetic recordings of Monday 2 Nov 2026; the minutes are worked out by hand. */
const activity = (n: number, extra: Partial<Activity> = {}): Activity => ({ id: uuid(n), source: "manual", sport: "running", day: MON, durationSeconds: 3000, ...extra });
const guided = (n: number): WorkoutSession => ({
  id: uuid(n), startedAtMs: NOON, finishedAtMs: NOON + 3_600_000, activeSeconds: 3000, totalSeconds: 3600, pausedSeconds: 600, restSeconds: 900,
  pauses: [{ fromMs: NOON + 60_000, toMs: NOON + 660_000 }], closeReason: "completed", sets: [], counts: { done: 0, skipped: 0, partial: 0, notDone: 0 },
});

describe("the sessions the load counts", () => {
  it("a session with no effort is there with null, never 0", () => {
    expect(loadSessions([], [activity(1), activity(2)], [{ id: uuid(2), rpe: 6 }])).toEqual([
      { day: MON, minutes: 50, rpe: null },
      { day: MON, minutes: 50, rpe: 6 },
    ]);
  });
  it("a guided workout lasts its active time: the 10 minutes of pause are not work", () => {
    expect(loadSessions([guided(3)], [], [{ id: uuid(3), rpe: 7 }])).toEqual([{ day: MON, minutes: 50, rpe: 7 }]);
  });
  it("the guided workout and the watch that recorded it are one session, whichever of the two holds the effort", () => {
    const watch = activity(4, { source: "intervals", sport: "strength", startMinute: 12 * 60 + 2, durationSeconds: 3300 });
    for (const rated of [3, 4]) expect(loadSessions([guided(3)], [watch], [{ id: uuid(rated), rpe: 7 }])).toEqual([{ day: MON, minutes: 50, rpe: 7 }]);
    // Both said: the effort of the recording that counts, once.
    expect(loadSessions([guided(3)], [watch], [{ id: uuid(4), rpe: 3 }, { id: uuid(3), rpe: 7 }])).toEqual([{ day: MON, minutes: 50, rpe: 7 }]);
  });
  it("two sessions of the same day that do not overlap stay two, and an effort without its session counts for nothing", () => {
    const morning = activity(5, { startMinute: 420 });
    expect(loadSessions([guided(3)], [morning], [{ id: uuid(5), rpe: 2 }, { id: uuid(99), rpe: 9 }])).toHaveLength(2);
    expect(loadSessions([], [], [{ id: uuid(99), rpe: 9 }])).toEqual([]);
  });
});
