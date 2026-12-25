import { describe, expect, it } from "vitest";
import { parseScript } from "./script";
import { createCustomExercise } from "./customexercise";
import { exerciseBests, exerciseKey, exerciseLibrary, exerciseSessions, exerciseSets, strengthStats } from "./exercises";
import type { LiveResult, SetOutcome, WorkoutSession } from "./liveworkout";
import { DEFAULT_PROGRESSION, isLimitSet, nextLoad, nextTimeFor, suggestProgression, workoutExercises, type ProgressionRule } from "./progression";

const DAY = 24 * 3600 * 1000;
const T0 = 1_796_119_200_000;

function session(id: string, atMs: number, sets: readonly (readonly [string, LiveResult, SetOutcome?])[]): WorkoutSession {
  const list = sets.map(([label, result, outcome], i) => ({ phase: { index: i, kind: "set" as const, label, setNumber: i + 1 }, outcome: outcome ?? ("done" as SetOutcome), result }));
  const done = list.filter((s) => s.outcome === "done").length;
  return { id, startedAtMs: atMs, finishedAtMs: atMs + 1000, activeSeconds: 1, totalSeconds: 1, pausedSeconds: 0, restSeconds: 0, pauses: [], closeReason: "completed", sets: list, counts: { done, skipped: list.length - done, partial: 0, notDone: 0 } };
}

describe("exerciseKey", () => {
  it("ignores case, accents, punctuation and spacing", () => {
    expect(exerciseKey("  Pull-Up ")).toBe("pull up");
    expect(exerciseKey("pull   up")).toBe("pull up");
    expect(exerciseKey("Pliégé")).toBe("pliege");
    expect(exerciseKey("---")).toBe("");
  });
});

const s1 = session("a", T0, [
  ["Pull-up", { reps: 8, loadKg: 10 }],
  ["Pull-up", { reps: 6, loadKg: 10 }],
  ["Pull-up", { reps: 9, loadKg: 10 }, "skipped"],
  ["Plank", { seconds: 60 }],
]);
const s2 = session("b", T0 + 7 * DAY, [
  ["pull up", { reps: 8, loadKg: 12 }],
  ["pull up", { reps: 5 }],
]);

describe("exercise history", () => {
  const sets = exerciseSets([s2, s1]);
  it("lists only done sets, oldest session first, merging spellings", () => {
    expect(sets.map((s) => `${s.sessionId}:${s.key}`)).toEqual(["a:pull up", "a:pull up", "a:plank", "b:pull up", "b:pull up"]);
  });
  it("summarises sessions newest first; volume and reps are null when nothing was recorded", () => {
    const [latest, first] = exerciseSessions(sets, "pull up");
    expect(latest?.sessionId).toBe("b");
    expect(latest?.top.loadKg).toBe(12);
    expect(latest?.volumeKg).toBe(96); // only the set with both reps and load counts
    expect(latest?.totalReps).toBe(13);
    expect(first?.volumeKg).toBe(8 * 10 + 6 * 10);
    expect(exerciseSessions(sets, "plank")[0]?.totalReps).toBeNull();
    expect(exerciseSessions(sets, "plank")[0]?.volumeKg).toBeNull();
  });
  it("library: latest name, most recent first", () => {
    const lib = exerciseLibrary(sets);
    expect(lib.map((e) => e.key)).toEqual(["pull up", "plank"]);
    expect(lib[0]).toMatchObject({ name: "pull up", sessions: 2, sets: 4 });
  });
  it("bests are recorded sets", () => {
    const b = exerciseBests(sets, "pull up");
    expect(b.heaviest?.loadKg).toBe(12);
    expect(b.mostReps?.reps).toBe(8);
    expect(exerciseBests(sets, "plank").longestHold?.seconds).toBe(60);
    expect(exerciseBests(sets, "plank").heaviest).toBeNull();
  });
  it("stats over a window", () => {
    const now = T0 + 8 * DAY;
    const one = strengthStats(sets, 1, now);
    expect(one).toMatchObject({ sessions: 1, sets: 2, reps: 13, volumeKg: 96 });
    const four = strengthStats(sets, 4, now);
    expect(four).toMatchObject({ sessions: 2, sets: 5, volumeKg: 8 * 10 + 6 * 10 + 96 });
    expect(four.exercises[0]?.key).toBe("pull up");
    expect(strengthStats(sets, 1, T0 + 60 * DAY)).toMatchObject({ sessions: 0, sets: 0, reps: null, volumeKg: null });
  });
});

describe("progression (SCI-TR-05)", () => {
  const rule: ProgressionRule = DEFAULT_PROGRESSION; // 6-10, step 2 kg
  const last = (sets: readonly LiveResult[]) => exerciseSessions(exerciseSets([session("x", T0, sets.map((r) => ["Squat", r] as const))]), "squat")[0];

  it("computes the next load as 2% rounded up to the step, none above 10%", () => {
    expect(nextLoad(100, 2)).toBe(102); // 2% = 2
    expect(nextLoad(60, 2.5)).toBe(62.5); // 2% = 1.2 → one step
    expect(nextLoad(200, 2)).toBe(204); // 2% = 4
    expect(nextLoad(10, 2)).toBeNull(); // one step = 20% > 10%
    expect(nextLoad(20, 2)).toBe(22); // exactly 10%
  });
  it("no data", () => {
    expect(suggestProgression(undefined, rule)).toEqual({ kind: "no-data" });
    expect(suggestProgression(last([{ loadKg: 50 }]), rule)).toEqual({ kind: "no-data" });
  });
  it("adds a rep while a set is below the top of the range", () => {
    expect(suggestProgression(last([{ reps: 10, loadKg: 50 }, { reps: 8, loadKg: 50 }]), rule)).toEqual({ kind: "add-reps", loadKg: 50, reps: 9 });
    expect(suggestProgression(last([{ reps: 3, loadKg: 50 }]), rule)).toEqual({ kind: "add-reps", loadKg: 50, reps: 6 });
  });
  it("raises the load when every set reached the top", () => {
    expect(suggestProgression(last([{ reps: 10, loadKg: 100 }, { reps: 11, loadKg: 100 }]), rule)).toEqual({ kind: "increase-load", fromKg: 100, toKg: 102, reps: 6 });
  });
  it("holds back after a limit set (RIR 0) and when one step is too large", () => {
    expect(suggestProgression(last([{ reps: 10, loadKg: 100 }, { reps: 10, loadKg: 100, rir: 0 }]), rule)).toMatchObject({ kind: "repeat", reason: "limit-set" });
    expect(suggestProgression(last([{ reps: 10, loadKg: 8 }]), rule)).toMatchObject({ kind: "repeat", reason: "step-too-large" });
  });
  it("RPE 10 is the same limit as RIR 0 (Zourdos 2016: RPE = 10 − RIR); a lower RPE or none says nothing, and a recorded RIR wins over the RPE", () => {
    const top = (extra: LiveResult) => suggestProgression(last([{ reps: 10, loadKg: 100 }, { reps: 10, loadKg: 100, ...extra }]), rule);
    expect(top({ rpe: 10 })).toMatchObject({ kind: "repeat", reason: "limit-set" });
    expect(top({ rpe: 9 })).toMatchObject({ kind: "increase-load", toKg: 102 });
    expect(top({ rpe: 10, rir: 2 })).toMatchObject({ kind: "increase-load" });
    expect(top({ rir: 0, rpe: 7 })).toMatchObject({ kind: "repeat", reason: "limit-set" });
    expect(isLimitSet(undefined)).toBe(false);
  });
  it("nextTimeFor: one entry per exercise in the order of the workout, from the last session; never done is null (not 0)", () => {
    const sets = exerciseSets([session("a", T0, [["Squat", { reps: 10, loadKg: 100 }], ["Pull-up", { reps: 5 }]])]);
    const next = nextTimeFor([{ name: "Squat", plannedKg: 90 }, { name: "squat" }, { name: "Dips" }, { name: "Pull-up" }], sets, rule);
    expect(next.map((n) => [n.key, n.plannedKg, n.lastAtMs, n.suggestion.kind])).toEqual([
      ["squat", 90, T0, "increase-load"],
      ["dips", undefined, null, "no-data"],
      ["pull up", undefined, T0, "add-reps"],
    ]);
  });
  it("workoutExercises: the strength exercises inside repeats and circuits, with the kg of the script only when it gives kg", () => {
    const parsed = parseScript('3x8 Pull-up +10kg rir 2\n2x (3x5 Squat 70%1RM, 2x10 Push-up bw)\n10m Z1');
    if (!parsed.ok) throw new Error("fixture");
    expect(workoutExercises(parsed.value)).toEqual([{ name: "Pull-up", plannedKg: 10 }, { name: "Squat" }, { name: "Push-up" }]);
  });
  it("bodyweight: keeps adding reps beyond the range", () => {
    expect(suggestProgression(last([{ reps: 10 }]), rule)).toEqual({ kind: "add-reps", loadKg: null, reps: 11 });
  });
});

describe("exerciseLibrary with custom exercises", () => {
  const custom = (id: string, name: string) => {
    const made = createCustomExercise({ id, name, equipment: "rings" });
    if (!made.ok) throw new Error("fixture");
    return made.value;
  };
  it("lists a never-done custom exercise after the done ones, with no last date (null, not 0)", () => {
    const lib = exerciseLibrary(
      [{ key: "pull up", name: "Pull-up", sessionId: "s1", atMs: 1000, setNumber: 1, reps: 5 }],
      [custom("c1", "Ring row")],
    );
    expect(lib.map((e) => [e.name, e.sessions, e.lastAtMs])).toEqual([["Pull-up", 1, 1000], ["Ring row", 0, null]]);
  });
  it("merges a custom exercise with a done one of the same identity instead of duplicating it", () => {
    const lib = exerciseLibrary([{ key: "pull up", name: "Pull-up", sessionId: "s1", atMs: 1000, setNumber: 1, reps: 5 }], [custom("c1", "pull UP")]);
    expect(lib).toHaveLength(1);
    expect(lib[0]?.custom?.equipment).toBe("rings");
    expect(lib[0]?.name).toBe("Pull-up");
  });
});
