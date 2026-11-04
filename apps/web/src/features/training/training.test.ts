import { createPlannedWorkout, isIsoDate, type IsoDate, type PlannedWorkout, type PlannedWorkoutInput } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { buildWeek, changesBetween, copyDay, moveDay, removeOne, updateWorkout, workoutsOn, type EditorValues } from "./training";

/*
  A synthetic week (Monday 2 Nov 2026), worked out by hand:
    A  Monday 10:00 running 45 min   B  Monday (no time) strength, duration unknown
    C  Wednesday locked              D  Thursday, from intervals.icu, in sync, 30 min
*/

const day = (text: string): IsoDate => {
  if (!isIsoDate(text)) throw new Error(`not a day: ${text}`);
  return text;
};
const MON = day("2026-11-02");
const TUE = day("2026-11-03");
const WED = day("2026-11-04");
const THU = day("2026-11-05");

function workout(input: Omit<PlannedWorkoutInput, "script" | "source" | "sync"> & Partial<Pick<PlannedWorkoutInput, "source" | "sync" | "script">>): PlannedWorkout {
  const made = createPlannedWorkout({ script: "", source: "local", sync: "local-only", ...input });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const A = workout({ id: "a", day: MON, startTime: "10:00", title: "A", sport: "running", durationSeconds: 2700 });
const B = workout({ id: "b", day: MON, title: "B", sport: "strength" });
const C = workout({ id: "c", day: WED, title: "C", sport: "running", locked: true });
const D = workout({ id: "d", day: THU, title: "D", sport: "cycling", durationSeconds: 1800, source: "intervals", externalId: "icu-1", sync: "in-sync" });
const PLAN: readonly PlannedWorkout[] = [B, A, C, D];

const values = (over: Partial<EditorValues> = {}): EditorValues => ({ title: "A", sport: "running", day: MON, startTime: "10:00", script: "", durationSeconds: 2700, ...over });

describe("the week", () => {
  it("has seven days, Monday first, the timed workout before the untimed one, and the known load of each day", () => {
    const week = buildWeek(PLAN, MON);
    expect(week).toHaveLength(7);
    expect(week[0]?.day).toBe(MON);
    expect(week[0]?.workouts.map((w) => w.id)).toEqual(["a", "b"]);
    // Monday: two workouts, 2700 s known, one without a duration -> the day is not «known».
    expect(week[0]?.load).toEqual({ day: MON, count: 2, knownSeconds: 2700, durationKnown: false });
    expect(week[3]?.load.knownSeconds).toBe(1800);
    expect(week[3]?.load.durationKnown).toBe(true);
    expect(week[1]?.workouts).toEqual([]);
  });

  it("is empty, not a crash, when the day given is not a Monday", () => {
    expect(buildWeek(PLAN, TUE)).toEqual([]);
  });

  it("lists the workouts of a day in time order", () => {
    expect(workoutsOn(PLAN, MON).map((w) => w.id)).toEqual(["a", "b"]);
  });
});

describe("what is written after an edit", () => {
  it("is only the workouts that changed, and what was removed", () => {
    const moved = moveDay(PLAN, MON, TUE);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const changes = changesBetween(PLAN, moved.value);
    expect(changes.put.map((w) => w.id).sort()).toEqual(["a", "b"]);
    expect(changes.put.every((w) => w.day === TUE)).toBe(true);
    expect(changes.remove).toEqual([]);
    // Undoing is the same difference the other way: the same two workouts go back.
    expect(changesBetween(moved.value, PLAN).put.map((w) => w.id).sort()).toEqual(["a", "b"]);
    const removed = removeOne(PLAN, "a");
    expect(removed.ok && changesBetween(PLAN, removed.value)).toEqual({ put: [], remove: ["a"] });
  });

  it("writes nothing when nothing changed", () => {
    expect(changesBetween(PLAN, PLAN)).toEqual({ put: [], remove: [] });
  });
});

describe("whole days", () => {
  it("a locked workout refuses the whole move and nothing changes", () => {
    const moved = moveDay(PLAN, WED, TUE);
    expect(moved).toEqual({ ok: false, error: "locked" });
  });

  it("moving a day onto itself is refused", () => {
    expect(moveDay(PLAN, MON, MON)).toEqual({ ok: false, error: "same-day" });
  });

  it("copying a day adds one local-only, unlocked copy per workout under the ids given and leaves the originals", () => {
    const copied = copyDay(PLAN, MON, TUE, ["n1", "n2"]);
    expect(copied.ok).toBe(true);
    if (!copied.ok) return;
    expect(copied.value).toHaveLength(6);
    const copies = copied.value.filter((w) => w.day === TUE);
    expect(copies.map((w) => w.id).sort()).toEqual(["n1", "n2"]);
    expect(copies.every((w) => w.source === "local" && w.sync === "local-only" && w.externalId === undefined)).toBe(true);
    expect(workoutsOn(copied.value, MON)).toHaveLength(2);
  });

  it("copying needs one new id per workout", () => {
    expect(copyDay(PLAN, MON, TUE, ["only-one"])).toEqual({ ok: false, error: "invalid-id" });
  });
});

describe("saving from the editor", () => {
  it("clears a start time and a duration that the new values no longer have (a bare patch could not)", () => {
    const next = updateWorkout(PLAN, "a", values({ startTime: "", durationSeconds: undefined }));
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const a = next.value.find((w) => w.id === "a");
    expect(a?.startTime).toBeUndefined();
    expect(a?.durationSeconds).toBeUndefined();
    expect(a?.sync).toBe("local-only");
  });

  it("a workout from intervals.icu that is changed here becomes «needs-send»: the difference stays on this device", () => {
    const next = updateWorkout(PLAN, "d", values({ title: "D2", sport: "cycling", day: THU, startTime: "", durationSeconds: undefined }));
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    const d = next.value.find((w) => w.id === "d");
    expect(d).toMatchObject({ title: "D2", sync: "needs-send", source: "intervals", externalId: "icu-1" });
    expect(d?.durationSeconds).toBeUndefined();
  });

  it("changes the day through the plan's own move", () => {
    const next = updateWorkout(PLAN, "a", values({ day: TUE }));
    expect(next.ok && next.value.find((w) => w.id === "a")?.day).toBe(TUE);
  });

  it("refuses a locked workout", () => {
    expect(updateWorkout(PLAN, "c", values({ day: WED }))).toEqual({ ok: false, error: "locked" });
  });
});
