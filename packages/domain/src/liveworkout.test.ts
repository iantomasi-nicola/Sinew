import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  apply,
  createWorkoutSession,
  cuesFor,
  currentPhase,
  elapsedSeconds,
  phaseRemainingSeconds,
  settle,
  start,
  toSavedSession,
  type LiveError,
  type LiveEvent,
  type LiveState,
  type WorkoutSession,
} from "./liveworkout";
import type { Result } from "./result";
import { parseScript, type Workout } from "./script";

const T0 = 1_000_000;
const sec = (n: number): number => n * 1000;

function workoutOf(text: string): Workout {
  const r = parseScript(text);
  if (!r.ok) throw new Error(`script issues: ${JSON.stringify(r.error)}`);
  return r.value;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

function begun(text: string, defaultRestSeconds?: number): LiveState {
  const s = start(deepFreeze(workoutOf(text)), T0, { sessionId: "s1", ...(defaultRestSeconds !== undefined ? { defaultRestSeconds } : {}) });
  if (!s.ok) throw new Error(JSON.stringify(s.error));
  return step(s.value, { type: "begin" }, T0);
}

function step(state: LiveState, event: LiveEvent, nowMs: number): LiveState {
  const r = apply(state, event, nowMs);
  if (!r.ok) throw new Error(`${event.type} failed: ${JSON.stringify(r.error)}`);
  return r.value;
}

function errorOf(state: LiveState, event: LiveEvent, nowMs: number): LiveError {
  const r = apply(state, event, nowMs);
  if (r.ok) throw new Error(`${event.type} should fail`);
  return r.error;
}

function sessionOf(state: LiveState): WorkoutSession {
  const r = toSavedSession(state);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
}

const roundTrip = (state: LiveState): LiveState => JSON.parse(JSON.stringify(state)) as LiveState;

describe("timeline", () => {
  it("flattens 5x(3m 95% pace, 2m Z1) into ten timed intervals", () => {
    const s = begun("5x (3m 95% pace, 2m Z1)");
    expect(s.phases).toHaveLength(10);
    expect(s.phases[0]).toMatchObject({ kind: "interval", durationSeconds: 180, round: { index: 1, of: 5 }, target: { percent: 95, of: "pace" } });
    expect(s.phases[9]).toMatchObject({ kind: "interval", durationSeconds: 120, round: { index: 5, of: 5 } });
  });

  it("puts a rest after each strength set but not at the very end", () => {
    const s = begun("3x8 Pull-up +10kg rir 2 rest 90s");
    expect(s.phases.map((p) => p.kind)).toEqual(["set", "rest", "set", "rest", "set"]);
    expect(s.phases[0]).toMatchObject({ reps: 8, setNumber: 1, setCount: 3, rir: 2, load: { kg: 10 } });
  });

  it("uses the default rest only when the step has none", () => {
    expect(begun("2x5 Squat", 60).phases.map((p) => p.kind)).toEqual(["set", "rest", "set"]);
    expect(begun("2x5 Squat").phases.map((p) => p.kind)).toEqual(["set", "set"]);
  });

  it("makes an EMOM minute per phase and a single AMRAP phase with no fixed rounds", () => {
    const emom = begun("emom 12m (1x10 Push-up, rest 30s)");
    expect(emom.phases).toHaveLength(12);
    expect(emom.phases.filter((p) => p.restMinute === true)).toHaveLength(6);
    const amrap = begun("amrap 15m (1x5 Pull-up, 1x10 Push-up)");
    expect(amrap.phases).toHaveLength(1);
    expect(amrap.phases[0]).toMatchObject({ kind: "amrap", durationSeconds: 900 });
    expect(amrap.phases[0]?.items).toHaveLength(2);
  });

  it("rejects empty scripts and bad options without throwing", () => {
    const empty = start({ steps: [] }, T0, { sessionId: "x" });
    expect(empty).toEqual({ ok: false, error: { code: "empty-workout" } });
    const noId = start(workoutOf("10m Z1"), T0, { sessionId: "" });
    expect(noId.ok).toBe(false);
    const huge = start(workoutOf("100x (50x (10s))"), T0, { sessionId: "x" });
    expect(huge).toEqual({ ok: false, error: { code: "too-many-phases" } });
  });
});

describe("running intervals", () => {
  it("ends timed phases by itself, at the exact instant, and finishes as completed", () => {
    const s = begun("5x (3m 95% pace, 2m Z1)");
    expect(phaseRemainingSeconds(s, T0 + sec(60))).toBe(120);
    expect(currentPhase(s, T0 + sec(181))?.index).toBe(1);
    const lateTick = settle(s, T0 + sec(5 * 300 + 10));
    expect(lateTick.status).toBe("finishing");
    const session = sessionOf(lateTick);
    expect(session.closeReason).toBe("completed");
    expect(session.activeSeconds).toBe(1500);
    expect(session.counts).toEqual({ done: 10, skipped: 0, partial: 0, notDone: 0 });
    expect(session.sets.every((x) => x.source === "timer")).toBe(true);
  });

  it("resumes with the same remaining time after a pause that does not count", () => {
    let s = begun("3m Z1 / 2m Z2");
    s = step(s, { type: "pause" }, T0 + sec(60));
    expect(phaseRemainingSeconds(s, T0 + sec(60))).toBe(120);
    expect(phaseRemainingSeconds(s, T0 + sec(3600))).toBe(120);
    expect(elapsedSeconds(s, T0 + sec(3600))).toBe(60);
    s = step(s, { type: "resume" }, T0 + sec(3600));
    expect(phaseRemainingSeconds(s, T0 + sec(3600))).toBe(120);
    expect(currentPhase(s, T0 + sec(3600 + 119))?.index).toBe(0);
    expect(currentPhase(s, T0 + sec(3600 + 121))?.index).toBe(1);
  });

  it("a long pause is in the total but not in the active time", () => {
    let s = begun("10m Z1");
    s = step(s, { type: "pause" }, T0 + sec(120));
    s = step(s, { type: "resume" }, T0 + sec(120 + 1800));
    s = step(s, { type: "finish" }, T0 + sec(120 + 1800 + 60));
    const session = sessionOf(s);
    expect(session.activeSeconds).toBe(180);
    expect(session.totalSeconds).toBe(1980);
    expect(session.pausedSeconds).toBe(1800);
    expect(session.closeReason).toBe("stopped-early");
    expect(session.sets[0]).toMatchObject({ outcome: "partial", result: { seconds: 180 } });
  });

  it("completes a distance interval by hand with the real time", () => {
    let s = begun("400mtr Z5");
    expect(phaseRemainingSeconds(s, T0 + sec(30))).toBeNull();
    s = step(s, { type: "completeSet", seconds: 88 }, T0 + sec(95));
    expect(s.status).toBe("finishing");
    expect(sessionOf(s).sets[0]?.result).toEqual({ seconds: 88 });
  });
});


describe("strength 3x8 with real results", () => {
  const text = "3x8 Pull-up +10kg rir 2 rest 90s";

  it("keeps what happened, not the plan, and the rest ends by itself", () => {
    let s = begun(text);
    s = step(s, { type: "completeSet" }, T0 + sec(40));
    expect(s.status).toBe("resting");
    expect(phaseRemainingSeconds(s, T0 + sec(70))).toBe(60);
    expect(currentPhase(s, T0 + sec(131))?.kind).toBe("set");
    s = step(s, { type: "completeSet", reps: 7, loadKg: 12.5, rpe: 9, rir: 1 }, T0 + sec(175));
    s = step(s, { type: "completeSet", reps: 5 }, T0 + sec(300));
    expect(s.status).toBe("finishing");
    const session = sessionOf(s);
    expect(session.closeReason).toBe("completed");
    expect(session.sets.map((x) => x.outcome)).toEqual(["done", "done", "done"]);
    expect(session.sets[0]?.result).toEqual({ reps: 8, loadKg: 10, rir: 2, seconds: 40 });
    expect(session.sets[1]?.result).toEqual({ reps: 7, loadKg: 12.5, rir: 1, rpe: 9, seconds: 45 });
    expect(session.sets[2]?.result).toEqual({ reps: 5, loadKg: 10, rir: 2, seconds: 35 });
    expect(session.restSeconds).toBe(180);
  });

  it("marks a skipped set as skipped and the unreached ones as not done", () => {
    let s = begun(text);
    s = step(s, { type: "skip" }, T0 + sec(10));
    s = step(s, { type: "finish" }, T0 + sec(20));
    const session = sessionOf(s);
    expect(session.sets.map((x) => x.outcome)).toEqual(["skipped", "not-done", "not-done"]);
    expect(session.counts).toEqual({ done: 0, skipped: 1, partial: 0, notDone: 2 });
    expect(session.closeReason).toBe("stopped-early");
  });

  it("extends and shortens a rest, never into the past", () => {
    let s = begun(text);
    s = step(s, { type: "completeSet" }, T0 + sec(40));
    s = step(s, { type: "extendRest", seconds: 30 }, T0 + sec(50));
    expect(phaseRemainingSeconds(s, T0 + sec(50))).toBe(110);
    s = step(s, { type: "shortenRest", seconds: 1000 }, T0 + sec(60));
    expect(s.status).toBe("running");
    expect(s.entries[2]?.startedAtMs).toBe(T0 + sec(60));
  });

  it("refuses results that make no sense and acts only where it fits", () => {
    const s = begun(text);
    expect(errorOf(s, { type: "completeSet", reps: -1 }, T0 + 1)).toEqual({ code: "invalid-result", field: "reps" });
    expect(errorOf(s, { type: "completeSet", rir: 11 }, T0 + 1)).toEqual({ code: "invalid-result", field: "rir" });
    expect(errorOf(s, { type: "completeSet", seconds: Number.NaN }, T0 + 1)).toEqual({ code: "invalid-result", field: "seconds" });
    expect(errorOf(s, { type: "extendRest", seconds: 5 }, T0 + 1)).toMatchObject({ code: "wrong-phase", phase: "set" });
    expect(errorOf(s, { type: "completeRound" }, T0 + 1)).toMatchObject({ code: "wrong-phase" });
    const resting = step(s, { type: "completeSet" }, T0 + sec(5));
    expect(errorOf(resting, { type: "completeSet" }, T0 + sec(6))).toMatchObject({ code: "wrong-phase", phase: "rest" });
    expect(errorOf(resting, { type: "extendRest", seconds: 0.5 }, T0 + sec(6))).toEqual({ code: "invalid-result", field: "seconds" });
  });

  it("a timed hold ends by itself", () => {
    const s = begun("2x30s Plank rest 20s");
    expect(s.phases[0]).toMatchObject({ kind: "hold", durationSeconds: 30 });
    expect(currentPhase(s, T0 + sec(31))?.kind).toBe("rest");
  });
});

describe("EMOM, AMRAP and circuits", () => {
  it("EMOM 12m: a minute is confirmed once and still lasts its minute", () => {
    let s = begun("emom 12m (1x10 Push-up)");
    s = step(s, { type: "completeSet", reps: 9 }, T0 + sec(40));
    expect(s.cursor).toBe(0);
    expect(errorOf(s, { type: "completeSet" }, T0 + sec(41))).toEqual({ code: "already-completed" });
    expect(currentPhase(s, T0 + sec(61))?.index).toBe(1);
    const end = settle(s, T0 + sec(720));
    expect(end.status).toBe("finishing");
    const session = sessionOf(end);
    expect(session.closeReason).toBe("completed");
    expect(session.sets).toHaveLength(12);
    expect(session.sets[0]).toMatchObject({ outcome: "done", source: "user", result: { reps: 9 } });
    expect(session.sets[1]).toMatchObject({ outcome: "done", source: "timer" });
  });

  it("EMOM 12m: finishing exactly when a minute runs out keeps the minutes done", () => {
    const s = begun("emom 12m (1x10 Push-up)");
    const session = sessionOf(step(s, { type: "finish" }, T0 + sec(300)));
    expect(session.counts).toEqual({ done: 5, skipped: 0, partial: 0, notDone: 7 });
    expect(session.closeReason).toBe("stopped-early");
  });

  it("EMOM 12m: finishing in the middle of a minute keeps it as partial", () => {
    const s = begun("emom 12m (1x10 Push-up)");
    const session = sessionOf(step(s, { type: "finish" }, T0 + sec(330)));
    expect(session.counts).toEqual({ done: 5, skipped: 0, partial: 1, notDone: 6 });
  });

  it("AMRAP 15m with 6 rounds ends on time and keeps the count", () => {
    let s = begun("amrap 15m (1x5 Pull-up, 1x10 Push-up)");
    for (let r = 1; r <= 6; r++) s = step(s, { type: "completeRound" }, T0 + sec(r * 120));
    expect(s.status).toBe("running");
    expect(phaseRemainingSeconds(s, T0 + sec(720))).toBe(180);
    const done = settle(s, T0 + sec(2000));
    expect(done.status).toBe("finishing");
    const session = sessionOf(done);
    expect(session.sets).toHaveLength(1);
    expect(session.sets[0]).toMatchObject({ outcome: "done", result: { rounds: 6 } });
    expect(session.finishedAtMs).toBe(T0 + sec(900));
    expect(session.closeReason).toBe("completed");
  });

  it("AMRAP: finishing early keeps the rounds as a partial block", () => {
    let s = begun("amrap 15m (1x5 Pull-up)");
    s = step(s, { type: "completeRound" }, T0 + sec(100));
    s = step(s, { type: "completeRound" }, T0 + sec(200));
    s = step(s, { type: "finish" }, T0 + sec(300));
    expect(sessionOf(s).sets[0]).toMatchObject({ outcome: "partial", result: { rounds: 2 } });
  });

  it("a circuit of 6 stations runs station by station, round by round", () => {
    let s = begun("circuit 2x (1x10 Squat, 1x10 Push-up, 1x10 Row, 1x10 Lunge, 1x10 Plank, 1x10 Dip)");
    expect(s.phases).toHaveLength(12);
    expect(s.phases[6]).toMatchObject({ label: "Squat", round: { index: 2, of: 2 } });
    for (let i = 0; i < 12; i++) s = step(s, { type: "completeSet" }, T0 + sec(30 * (i + 1)));
    expect(s.status).toBe("finishing");
    expect(sessionOf(s).counts.done).toBe(12);
  });
});

describe("finishing and discarding", () => {
  it("finish works from ready, running, paused and mid-set, and always yields a valid session", () => {
    const ready = start(workoutOf("3x8 Pull-up rest 90s"), T0, { sessionId: "r" });
    if (!ready.ok) throw new Error("start");
    const fromReady = sessionOf(step(ready.value, { type: "finish" }, T0 + 5));
    expect(fromReady).toMatchObject({ totalSeconds: 0, activeSeconds: 0, closeReason: "stopped-early" });
    expect(fromReady.counts.notDone).toBe(3);

    let paused = begun("3x8 Pull-up rest 90s");
    paused = step(paused, { type: "pause" }, T0 + sec(10));
    const fromPause = sessionOf(step(paused, { type: "finish" }, T0 + sec(500)));
    expect(fromPause).toMatchObject({ activeSeconds: 10, totalSeconds: 500, pausedSeconds: 490 });
  });

  it("finish twice is an error and does not duplicate the session", () => {
    let s = begun("3x8 Pull-up rest 90s");
    s = step(s, { type: "completeSet" }, T0 + sec(30));
    const finished = step(s, { type: "finish" }, T0 + sec(40));
    expect(errorOf(finished, { type: "finish" }, T0 + sec(41))).toEqual({ code: "already-finished" });
    const saved = step(finished, { type: "markSaved" }, T0 + sec(42));
    expect(errorOf(saved, { type: "finish" }, T0 + sec(43))).toEqual({ code: "already-finished" });
    expect(sessionOf(saved)).toEqual(sessionOf(finished));
    expect(errorOf(saved, { type: "markSaved" }, T0 + sec(44))).toMatchObject({ code: "illegal-transition" });
  });

  it("a session that is not finished cannot be saved", () => {
    expect(toSavedSession(begun("10m Z1"))).toEqual({ ok: false, error: { code: "not-finished", status: "running" } });
  });

  it("discard needs an explicit confirmation and then never gives a session", () => {
    const s = begun("10m Z1");
    expect(errorOf(s, { type: "discard", confirm: false }, T0 + 1)).toEqual({ code: "discard-not-confirmed" });
    const d = step(s, { type: "discard", confirm: true }, T0 + sec(5));
    expect(d.status).toBe("discarded");
    expect(toSavedSession(d)).toEqual({ ok: false, error: { code: "discarded" } });
    expect(errorOf(d, { type: "finish" }, T0 + sec(6))).toMatchObject({ code: "illegal-transition" });
    expect(elapsedSeconds(d, T0 + sec(999))).toBe(5);
  });

  it("illegal transitions are explicit errors", () => {
    const ready = start(workoutOf("10m Z1"), T0, { sessionId: "r" });
    if (!ready.ok) throw new Error("start");
    expect(errorOf(ready.value, { type: "pause" }, T0)).toMatchObject({ code: "illegal-transition", status: "ready" });
    expect(errorOf(ready.value, { type: "completeSet" }, T0)).toMatchObject({ code: "illegal-transition" });
    const running = step(ready.value, { type: "begin" }, T0);
    expect(errorOf(running, { type: "begin" }, T0)).toMatchObject({ code: "illegal-transition" });
    expect(errorOf(running, { type: "resume" }, T0)).toMatchObject({ code: "illegal-transition" });
    const paused = step(running, { type: "pause" }, T0 + 10);
    expect(errorOf(paused, { type: "pause" }, T0 + 20)).toMatchObject({ code: "illegal-transition", status: "paused" });
    expect(errorOf(paused, { type: "skip" }, T0 + 20)).toMatchObject({ code: "illegal-transition" });
    expect(errorOf(running, { type: "pause" }, T0 - 1)).toEqual({ code: "time-went-backwards" });
    expect(errorOf(running, { type: "pause" }, Number.NaN)).toEqual({ code: "invalid-time" });
  });

  it("tick changes nothing", () => {
    const s = begun("10m Z1");
    const r = apply(s, { type: "tick" }, T0 + sec(30));
    expect(r.ok && r.value === s).toBe(true);
  });
});

describe("reload", () => {
  it("a state restored from JSON answers like the live one", () => {
    let s = begun("3x8 Pull-up rest 90s");
    s = step(s, { type: "completeSet" }, T0 + sec(30));
    s = step(s, { type: "pause" }, T0 + sec(50));
    const back = roundTrip(s);
    expect(back).toEqual(s);
    const later = T0 + sec(4000);
    expect(elapsedSeconds(back, later)).toBe(elapsedSeconds(s, later));
    expect(phaseRemainingSeconds(back, later)).toBe(phaseRemainingSeconds(s, later));
    expect(step(back, { type: "resume" }, later)).toEqual(step(s, { type: "resume" }, later));
  });
});

describe("cues", () => {
  it("counts down 3-2-1 and signals the end of a rest, sound and voice separately", () => {
    let s = begun("1x5 Squat rest 10s / 1x5 Squat");
    s = step(s, { type: "completeSet" }, T0 + sec(20));
    const cues = cuesFor(s, T0 + sec(30), T0 + sec(20));
    const sounds = cues.filter((c) => c.kind === "sound").map((c) => `${c.id}@${(c.atMs - T0) / 1000}`);
    expect(sounds).toEqual(["countdown-3@27", "countdown-2@28", "countdown-1@29", "rest-end@30", "phase-start@30", "last-set@30"]);
    const voices = cues.filter((c) => c.kind === "voice");
    expect(voices).toHaveLength(6);
    expect(voices.find((c) => c.id === "phase-start")?.text).toBe("Squat");
  });

  it("does not repeat a cue when asked twice for the same instant", () => {
    const s = begun('10m Z1 "easy" / 5m Z2');
    expect(cuesFor(s, T0, T0)).toEqual([]);
    expect(cuesFor(s, T0).map((c) => c.id)).toEqual(["phase-start", "phase-start"]);
    const first = cuesFor(s, T0 + sec(600), T0 + sec(100));
    expect(cuesFor(s, T0 + sec(600), T0 + sec(600))).toEqual([]);
    expect(first.map((c) => c.id)).toContain("countdown-1");
  });

  it("signals halfway, the last set and the end", () => {
    let s = begun("4x5 Squat");
    for (let i = 0; i < 4; i++) s = step(s, { type: "completeSet" }, T0 + sec(10 * (i + 1)));
    const ids = cuesFor(s, T0 + sec(40), T0).filter((c) => c.kind === "sound").map((c) => c.id);
    expect(ids).toContain("halfway");
    expect(ids).toContain("last-set");
    expect(ids[ids.length - 1]).toBe("finished");
  });

  it("emits no countdown while paused", () => {
    let s = begun("1m Z1");
    s = step(s, { type: "pause" }, T0 + sec(30));
    expect(cuesFor(s, T0 + sec(9999), T0 + sec(30)).filter((c) => c.id.startsWith("countdown"))).toEqual([]);
  });
});

// ------------------------------------------------------------------------------------------------ properties

const SCRIPTS = [
  "5x (3m 95% pace, 2m Z1)",
  "3x8 Pull-up +10kg rir 2 rest 90s",
  "emom 12m (1x10 Push-up, rest 30s)",
  "amrap 15m (1x5 Pull-up, 1x10 Push-up)",
  "circuit 2x (1x10 Squat, 1x10 Push-up, 1x10 Row, 1x10 Lunge, 1x10 Plank, 1x10 Dip)",
  "400mtr Z5 / 2x30s Plank rest 20s / 1x5 Squat",
] as const;

const optionalInt = (min: number, max: number): fc.Arbitrary<number | undefined> => fc.option(fc.integer({ min, max }), { nil: undefined });

const completeArb: fc.Arbitrary<LiveEvent> = fc.record({ reps: optionalInt(0, 30), loadKg: optionalInt(0, 200), rpe: optionalInt(0, 10) }).map(
  (e): LiveEvent => ({
    type: "completeSet",
    ...(e.reps !== undefined ? { reps: e.reps } : {}),
    ...(e.loadKg !== undefined ? { loadKg: e.loadKg } : {}),
    ...(e.rpe !== undefined ? { rpe: e.rpe } : {}),
  }),
);

const eventArb: fc.Arbitrary<LiveEvent> = fc.oneof(
  { weight: 4, arbitrary: completeArb },
  { weight: 2, arbitrary: fc.constant<LiveEvent>({ type: "completeRound" }) },
  { weight: 2, arbitrary: fc.constant<LiveEvent>({ type: "skip" }) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 60 }).map((seconds): LiveEvent => ({ type: "extendRest", seconds })) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 60 }).map((seconds): LiveEvent => ({ type: "shortenRest", seconds })) },
  { weight: 2, arbitrary: fc.constant<LiveEvent>({ type: "pause" }) },
  { weight: 2, arbitrary: fc.constant<LiveEvent>({ type: "resume" }) },
  { weight: 1, arbitrary: fc.constant<LiveEvent>({ type: "tick" }) },
  { weight: 2, arbitrary: fc.constant<LiveEvent>({ type: "begin" }) },
  { weight: 1, arbitrary: fc.boolean().map((confirm): LiveEvent => ({ type: "discard", confirm })) },
);

type Move = Readonly<{ dt: number; event: LiveEvent }>;
const stepsArb = fc.array(fc.record({ dt: fc.integer({ min: 0, max: 400_000 }), event: eventArb }), { maxLength: 40 });
const scriptArb = fc.constantFrom(...SCRIPTS);

function fresh(text: string): LiveState {
  const s = start(deepFreeze(workoutOf(text)), T0, { sessionId: "p" });
  if (!s.ok) throw new Error("start");
  return deepFreeze(s.value);
}

type Trace = readonly Readonly<{ state: LiveState; nowMs: number }>[];

/**
 * Runs events from `startMs`, ignoring the refused ones. Every state is frozen deeply, so any mutation of an input throws;
 * the input is also compared byte for byte before and after each call, and a refused event must be refused identically again.
 */
function run(initial: LiveState, moves: readonly Move[], startMs: number = T0): Trace {
  const trace: { state: LiveState; nowMs: number }[] = [{ state: initial, nowMs: startMs }];
  let state = initial;
  let now = startMs;
  for (const { dt, event } of moves) {
    now += dt;
    const before = JSON.stringify(state);
    const r = apply(state, event, now);
    expect(JSON.stringify(state)).toBe(before);
    if (r.ok) state = deepFreeze(r.value);
    else expect(apply(state, event, now)).toEqual(r);
    trace.push({ state, nowMs: now });
  }
  return trace;
}

function validSession(session: WorkoutSession, state: LiveState): void {
  const workPhases = state.phases.filter((p) => p.kind !== "rest" && p.restMinute !== true).length;
  expect(session.sets).toHaveLength(workPhases);
  const c = session.counts;
  expect(c.done + c.skipped + c.partial + c.notDone).toBe(workPhases);
  expect(session.activeSeconds).toBeGreaterThanOrEqual(0);
  expect(session.activeSeconds).toBeLessThanOrEqual(session.totalSeconds);
  expect(session.pausedSeconds).toBeCloseTo(session.totalSeconds - session.activeSeconds, 6);
  expect(session.finishedAtMs).toBeGreaterThanOrEqual(session.startedAtMs);
  expect(session.id).toBe("p");
  if (session.closeReason === "completed") expect(c.partial + c.notDone).toBe(0);
  expect(JSON.parse(JSON.stringify(session))).toEqual(session);
}

describe("properties", () => {
  it("finish from any reachable state gives a valid session, and a second finish adds nothing", () => {
    fc.assert(
      fc.property(scriptArb, stepsArb, fc.integer({ min: 0, max: 400_000 }), (text, moves, extra) => {
        const last = run(fresh(text), moves).at(-1);
        if (last === undefined) return;
        const end = last.nowMs + extra;
        const r = apply(last.state, { type: "finish" }, end);
        let finished: LiveState;
        if (r.ok) finished = r.value;
        else {
          // Only a terminal state refuses a finish: closed by itself already, or discarded on purpose.
          expect(["already-finished", "illegal-transition"]).toContain(r.error.code);
          finished = settle(last.state, end);
          if (finished.status === "discarded") return;
          expect(finished.status).toBe("finishing");
        }
        const first = toSavedSession(finished);
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        validSession(first.value, finished);
        expect(apply(finished, { type: "finish" }, end + 1)).toEqual({ ok: false, error: { code: "already-finished" } });
        expect(toSavedSession(finished)).toEqual(first);
      }),
      { numRuns: 300 },
    );
  });

  it("active time never decreases and never exceeds the wall time", () => {
    fc.assert(
      fc.property(scriptArb, stepsArb, (text, moves) => {
        let previous = 0;
        for (const { state, nowMs } of run(fresh(text), moves)) {
          const e = elapsedSeconds(state, nowMs);
          expect(e).toBeGreaterThanOrEqual(previous);
          expect(e).toBeLessThanOrEqual(state.beganAtMs === undefined ? 0 : (nowMs - state.beganAtMs) / 1000);
          previous = e;
        }
      }),
      { numRuns: 300 },
    );
  });

  it("serialize and deserialize anywhere: what follows is identical", () => {
    fc.assert(
      fc.property(scriptArb, stepsArb, fc.nat(), (text, moves, cut) => {
        const at = cut % (moves.length + 1);
        const mid = run(fresh(text), moves.slice(0, at)).at(-1);
        if (mid === undefined) return;
        const restored = deepFreeze(roundTrip(mid.state));
        expect(restored).toEqual(mid.state);
        const tail = moves.slice(at);
        const live = run(mid.state, tail, mid.nowMs);
        const reloaded = run(restored, tail, mid.nowMs);
        expect(reloaded.map((t) => t.state)).toEqual(live.map((t) => t.state));
        const probe = mid.nowMs + 123_456;
        expect(elapsedSeconds(restored, probe)).toBe(elapsedSeconds(mid.state, probe));
        expect(phaseRemainingSeconds(restored, probe)).toBe(phaseRemainingSeconds(mid.state, probe));
        expect(cuesFor(restored, probe, mid.nowMs)).toEqual(cuesFor(mid.state, probe, mid.nowMs));
      }),
      { numRuns: 200 },
    );
  });

  it("settling is idempotent and cues never repeat across consecutive windows", () => {
    fc.assert(
      fc.property(scriptArb, stepsArb, (text, moves) => {
        const trace = run(fresh(text), moves);
        const last = trace.at(-1);
        if (last === undefined) return;
        const settled = settle(last.state, last.nowMs);
        expect(settle(settled, last.nowMs)).toEqual(settled);
        const stamps = [T0 - 1, ...trace.map((t) => t.nowMs)];
        const seen: string[] = [];
        for (let i = 1; i < stamps.length; i++) {
          const prev = stamps[i - 1];
          const now = stamps[i];
          if (prev === undefined || now === undefined || now <= prev) continue;
          for (const c of cuesFor(last.state, now, prev)) seen.push(`${c.kind}:${c.id}:${c.atMs}`);
        }
        expect(new Set(seen).size).toBe(seen.length);
      }),
      { numRuns: 150 },
    );
  });
});

describe("cues of a phase that lasted no time", () => {
  it("announces one phase start per instant when a phase is completed at the very moment it began", () => {
    let s = begun("5x (3m 95% pace, 2m Z1)");
    s = step(s, { type: "completeSet" }, T0);
    const starts = cuesFor(s, T0, T0 - 1).filter((c) => c.kind === "sound" && c.id === "phase-start");
    expect(starts).toHaveLength(1);
    const keys = cuesFor(s, T0, T0 - 1).map((c) => `${c.kind}:${c.id}:${c.atMs}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("the sport of a live session (SNW-1090)", () => {
  const finish = (options: { sport?: string }): Result<WorkoutSession, LiveError> => {
    const started = start(workoutOf("3x8 squat 60kg"), T0, { sessionId: "s1", ...options });
    if (!started.ok) throw new Error("start");
    let s = started.value;
    for (const [dt, event] of [[0, { type: "begin" }], [30, { type: "completeSet", reps: 8, loadKg: 60 }], [60, { type: "finish" }]] as const) {
      const next = apply(s, event, T0 + sec(dt));
      if (!next.ok) throw new Error("apply");
      s = next.value;
    }
    return toSavedSession(s);
  };

  it("goes from the options to the saved session, and survives a JSON round trip", () => {
    const saved = finish({ sport: "strength" });
    expect(saved.ok && saved.value.sport).toBe("strength");
    expect(saved.ok && createWorkoutSession(JSON.parse(JSON.stringify(saved.value)) as WorkoutSession).ok).toBe(true);
  });

  it("is absent when the caller does not know it, never a made-up default", () => {
    const saved = finish({});
    expect(saved.ok && saved.value).not.toHaveProperty("sport");
  });

  it("refuses a blank sport as an option and in a stored session", () => {
    expect(start(workoutOf("3x8 squat 60kg"), T0, { sessionId: "s1", sport: "  " })).toEqual({ ok: false, error: { code: "invalid-option", field: "sport" } });
    const saved = finish({ sport: "strength" });
    if (!saved.ok) throw new Error("save");
    expect(createWorkoutSession({ ...saved.value, sport: " " }).ok).toBe(false);
  });
});

describe("createWorkoutSession", () => {
  const finishedSession = (): WorkoutSession => {
    let s = begun("3x8 squat 60kg");
    s = step(s, { type: "completeSet", reps: 8, loadKg: 60 }, T0 + sec(30));
    s = step(s, { type: "finish" }, T0 + sec(60));
    return sessionOf(s);
  };
  const changed = (patch: Partial<WorkoutSession>): WorkoutSession => ({ ...finishedSession(), ...patch });

  it("accepts what toSavedSession produces, also after a JSON round trip", () => {
    const session = finishedSession();
    expect(createWorkoutSession(session).ok).toBe(true);
    expect(createWorkoutSession(JSON.parse(JSON.stringify(session)) as WorkoutSession).ok).toBe(true);
  });

  it("refuses a finish before the start, negative durations and an empty id", () => {
    const base = finishedSession();
    expect(createWorkoutSession(changed({ finishedAtMs: base.startedAtMs - 1 })).ok).toBe(false);
    expect(createWorkoutSession(changed({ activeSeconds: -1 })).ok).toBe(false);
    expect(createWorkoutSession(changed({ id: "" })).ok).toBe(false);
  });

  it("refuses counts that do not match the sets and durations that do not add up", () => {
    const base = finishedSession();
    expect(createWorkoutSession(changed({ counts: { ...base.counts, done: base.counts.done + 1 } })).ok).toBe(false);
    expect(createWorkoutSession(changed({ pausedSeconds: base.pausedSeconds + 5 })).ok).toBe(false);
  });

  it("refuses a result out of range", () => {
    const base = finishedSession();
    const first = base.sets[0];
    if (first === undefined) throw new Error("no sets");
    const broken = changed({ sets: [{ ...first, result: { reps: 1_000_000 } }, ...base.sets.slice(1)] });
    expect(createWorkoutSession(broken)).toMatchObject({ ok: false, error: { code: "invalid-session" } });
  });
});
