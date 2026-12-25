import { parseScript, type Workout } from "@sinew/domain";
import { cuesFor, settle } from "@sinew/domain/live-workout";
import { describe, expect, it } from "vitest";
import { canUndo, formatClock, instantFor, liveView, nudge, numberText, parseKg, parseReps, setDefaults, speechFor, startSession, step, undoLast, UNDO_DEPTH, type Session, type SpeechWords } from "./model";

const T0 = 1_000_000;
const sec = (n: number): number => n * 1000;

function workoutOf(text: string): Workout {
  const r = parseScript(text);
  if (!r.ok) throw new Error(`script issues: ${JSON.stringify(r.error)}`);
  return r.value;
}

function begun(text: string, defaultRestSeconds?: number): Session {
  const made = startSession(workoutOf(text), T0, { sessionId: "s1", ...(defaultRestSeconds !== undefined ? { defaultRestSeconds } : {}) });
  if (!made.ok) throw new Error(JSON.stringify(made.error));
  return go(made.value, { type: "begin" }, T0);
}

function go(session: Session, event: Parameters<typeof step>[1], nowMs: number): Session {
  const r = step(session, event, nowMs);
  if (!r.ok) throw new Error(`${event.type} failed: ${JSON.stringify(r.error)}`);
  return r.value;
}

describe("formatClock", () => {
  it("rounds a countdown up and an elapsed time down", () => {
    expect(formatClock(89.2, "down")).toBe("1:30");
    expect(formatClock(89.2, "up")).toBe("1:29");
    expect(formatClock(0.0001, "down")).toBe("0:01");
    expect(formatClock(0, "down")).toBe("0:00");
    expect(formatClock(60, "down")).toBe("1:00");
  });
  it("adds hours from 3600 seconds and never goes negative", () => {
    expect(formatClock(3600, "up")).toBe("1:00:00");
    expect(formatClock(3725, "up")).toBe("1:02:05");
    expect(formatClock(-5, "up")).toBe("0:00");
  });
});

describe("numbers typed on a phone", () => {
  it("reads a comma or a dot, and keeps empty apart from zero", () => {
    expect(parseKg("72,5")).toEqual({ kind: "value", value: 72.5 });
    expect(parseKg("72.5")).toEqual({ kind: "value", value: 72.5 });
    expect(parseKg("0")).toEqual({ kind: "value", value: 0 });
    expect(parseKg("  ")).toEqual({ kind: "empty" });
    expect(parseReps("")).toEqual({ kind: "empty" });
  });
  it("refuses what is not a number, a fraction of a rep, a negative and an absurd load", () => {
    expect(parseKg("abc")).toEqual({ kind: "invalid" });
    expect(parseKg("-3")).toEqual({ kind: "invalid" });
    expect(parseKg("1001")).toEqual({ kind: "invalid" });
    expect(parseReps("8.5")).toEqual({ kind: "invalid" });
    expect(parseReps("10001")).toEqual({ kind: "invalid" });
  });
  it("writes numbers with the decimal sign of the language", () => {
    expect(numberText(12.5, true)).toBe("12,5");
    expect(numberText(12.5, false)).toBe("12.5");
    expect(numberText(10, true)).toBe("10");
    expect(numberText(null, true)).toBe("");
  });
  it("nudges by a step, never below zero, and leaves empty and unreadable fields alone when going down", () => {
    expect(nudge("10", 2.5, false, true)).toBe("12,5");
    expect(nudge("8", 1, true, false)).toBe("9");
    expect(nudge("1", -2.5, false, false)).toBe("0");
    expect(nudge("", -1, true, false)).toBe("");
    expect(nudge("", 1, true, false)).toBe("1");
    expect(nudge("abc", 1, true, false)).toBe("abc");
  });
});

describe("what a set starts with", () => {
  it("takes the plan: 8 reps at 10 kg", () => {
    const s = begun("3x8 Pull-up +10kg rir 2 rest 90s");
    expect(setDefaults(s.state, s.state.phases[0]!)).toEqual({ reps: 8, kg: 10 });
  });
  it("takes the load the athlete really used in the previous set of the same exercise", () => {
    let s = begun("3x8 Pull-up +10kg rest 90s");
    s = go(s, { type: "completeSet", reps: 7, loadKg: 12 }, T0 + sec(20));
    // The 90 s rest ends at T0 + 110 s: set 2 (phase 2) is then the current one.
    const settled = settle(s.state, T0 + sec(110));
    expect(settled.cursor).toBe(2);
    expect(setDefaults(settled, settled.phases[2]!)).toEqual({ reps: 8, kg: 12 });
  });
  it("has no load for a bodyweight set, which is not zero", () => {
    const s = begun("3x8 Pull-up rest 60s");
    expect(setDefaults(s.state, s.state.phases[0]!)).toEqual({ reps: 8, kg: null });
  });
  it("ignores a skipped set when looking for the previous load", () => {
    let s = begun("3x8 Pull-up +10kg rest 90s");
    s = go(s, { type: "skip" }, T0 + sec(5));
    const settled = settle(s.state, T0 + sec(5));
    // Phase 1 is the rest after the skipped set; skip it too to reach set 2.
    const next = go({ ...s, state: settled }, { type: "skip" }, T0 + sec(6));
    expect(next.state.cursor).toBe(2);
    expect(setDefaults(next.state, next.state.phases[2]!).kg).toBe(10);
  });
});

describe("undo", () => {
  it("takes a confirmed set back: the set is current again, with its start time", () => {
    const before = begun("3x8 Pull-up +10kg rest 90s");
    const after = go(before, { type: "completeSet", reps: 8, loadKg: 10 }, T0 + sec(20));
    expect(after.state.cursor).toBe(1);
    const back = undoLast(after, T0 + sec(25));
    expect(back).not.toBeNull();
    expect(back?.state.cursor).toBe(0);
    expect(back?.state.status).toBe("running");
    expect(back?.state.entries).toEqual([{ startedAtMs: T0 }]);
    // What is left to undo is the start itself (the session before «begin» was ready).
    expect(back?.undo.map((f) => f.status)).toEqual(["ready"]);
  });
  it("keeps the last 20 actions and no more", () => {
    let s = begun("30x1 Squat");
    for (let i = 1; i <= 25; i++) s = go(s, { type: "completeSet", reps: 1 }, T0 + sec(i));
    expect(s.undo).toHaveLength(UNDO_DEPTH);
  });
  it("is not offered when there is nothing to undo", () => {
    expect(canUndo({ state: begun("1x5 Squat").state, undo: [] }, T0)).toBe(false);
  });
  it("is not offered after an end that came from the clock, which would run out again", () => {
    // Skip the first 5 s interval at T0 + 1 s; the second ends by itself at T0 + 6 s.
    let s = begun("5s Z1 / 5s Z2");
    s = go(s, { type: "skip" }, T0 + sec(1));
    const ended = settle(s.state, T0 + sec(30));
    expect(ended.status).toBe("finishing");
    const closed = { state: ended, undo: s.undo };
    expect(canUndo(closed, T0 + sec(30))).toBe(false);
    expect(undoLast(closed, T0 + sec(30))).toBeNull();
  });
  it("is offered after the athlete confirmed the last set, and brings the set back", () => {
    let s = begun("1x5 Squat");
    s = go(s, { type: "completeSet", reps: 5 }, T0 + sec(10));
    expect(s.state.status).toBe("finishing");
    expect(canUndo(s, T0 + sec(11))).toBe(true);
    expect(undoLast(s, T0 + sec(11))?.state.status).toBe("running");
  });
  it("is offered after an early finish, which it takes back", () => {
    let s = begun("10m Z1");
    s = go(s, { type: "finish" }, T0 + sec(30));
    expect(s.state.closing?.reason).toBe("stopped-early");
    const back = undoLast(s, T0 + sec(40));
    expect(back?.state.status).toBe("running");
    expect(back?.state.closing).toBeUndefined();
  });
});

describe("the clock", () => {
  it("never goes before what the session already knows", () => {
    const s = go(begun("10m Z1"), { type: "pause" }, T0 + sec(60));
    expect(instantFor(s.state, T0 + sec(10))).toBe(T0 + sec(60));
    expect(instantFor(s.state, T0 + sec(90))).toBe(T0 + sec(90));
  });
});

describe("the live view", () => {
  it("counts down the 10 minute interval: at 4 minutes 6:00 are left, 40 % is gone, nothing is done yet", () => {
    const s = begun("10m Z1 / 5m Z2");
    const v = liveView(s.state, T0 + sec(240));
    expect(v.remainingSeconds).toBe(360);
    expect(v.progress).toBeCloseTo(0.4, 10);
    expect(v.workDone).toBe(0);
    expect(v.workTotal).toBe(2);
    expect(v.next?.durationSeconds).toBe(300);
    expect(v.elapsedSeconds).toBe(240);
  });
  it("moves to the second interval by itself at 10 minutes: 4:00 left at 11 minutes", () => {
    const s = begun("10m Z1 / 5m Z2");
    const v = liveView(s.state, T0 + sec(660));
    expect(v.phase?.index).toBe(1);
    expect(v.remainingSeconds).toBe(240);
    expect(v.workDone).toBe(1);
    expect(v.next).toBeNull();
  });
  it("freezes while paused: 1 minute lost in a pause does not count", () => {
    let s = begun("10m Z1");
    s = go(s, { type: "pause" }, T0 + sec(120));
    s = go(s, { type: "resume" }, T0 + sec(180));
    const v = liveView(s.state, T0 + sec(240));
    // Ran 120 s before the pause and 60 s after: 180 s of 600.
    expect(v.remainingSeconds).toBe(420);
    expect(v.elapsedSeconds).toBe(180);
  });
  it("counts AMRAP rounds and EMOM confirmation", () => {
    let a = begun("amrap 10m (1x5 Pull-up, 1x10 Push-up)");
    a = go(a, { type: "completeRound" }, T0 + sec(100));
    a = go(a, { type: "completeRound" }, T0 + sec(200));
    expect(liveView(a.state, T0 + sec(250)).rounds).toBe(2);
    let e = begun("emom 4m (1x10 Push-up)");
    expect(liveView(e.state, T0 + sec(10)).confirmed).toBe(false);
    e = go(e, { type: "completeSet" }, T0 + sec(10));
    expect(liveView(e.state, T0 + sec(11)).confirmed).toBe(true);
    expect(liveView(e.state, T0 + sec(11)).rounds).toBeNull();
  });
});

describe("what the voice says", () => {
  const words: SpeechWords = { go: "Via", rest: "Recupero", restEnd: "Fine recupero", halfway: "Metà", lastSet: "Ultima", finished: "Finito", countdown: ["Tre", "Due", "Uno"] };

  it("says the exercise at the start of a set and «Recupero» at the start of a rest", () => {
    let s = begun("2x5 Squat rest 60s");
    const start = cuesFor(s.state, T0).filter((c) => c.kind === "voice" && c.id === "phase-start");
    expect(start.map((c) => speechFor(s.state, c, words))).toEqual(["Squat"]);
    s = go(s, { type: "completeSet", reps: 5 }, T0 + sec(10));
    const rest = cuesFor(s.state, T0 + sec(10), T0 + sec(9)).filter((c) => c.kind === "voice" && c.id === "phase-start");
    expect(rest.map((c) => speechFor(s.state, c, words))).toEqual(["Recupero"]);
  });
  it("counts 3, 2, 1 before the end of a 10 second interval", () => {
    const s = begun("10s Z1");
    const out = cuesFor(s.state, T0 + sec(9), T0 + sec(6)).filter((c) => c.kind === "voice");
    expect(out.map((c) => [c.atMs - T0, speechFor(s.state, c, words)])).toEqual([
      [7000, "Tre"],
      [8000, "Due"],
      [9000, "Uno"],
    ]);
  });
  it("says «Via» for an interval with no name", () => {
    const s = begun("10s Z1");
    const c = cuesFor(s.state, T0).find((x) => x.kind === "voice" && x.id === "phase-start");
    expect(c === undefined ? null : speechFor(s.state, c, words)).toBe("Via");
  });
});

describe("starting", () => {
  it("refuses an empty workout with the reason of the domain", () => {
    const made = startSession({ steps: [] }, T0, { sessionId: "s" });
    expect(made.ok).toBe(false);
    if (!made.ok) expect(made.error.code).toBe("empty-workout");
  });
});
