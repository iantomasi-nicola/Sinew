import { err, ok, type Result } from "./result";
import type { IntensityTarget, Step, StrengthLoad, Workout } from "./script";

/**
 * Workout Live as a pure state machine. `LiveState` is plain JSON (no functions, no Date), every transition is
 * `apply(state, event, nowMs)`, and time is NEVER read from a clock: it is a parameter, and every duration is derived
 * from timestamps, so a state restored after a reload answers exactly like the one that never left memory.
 *
 *   ready -begin-> running <-> resting      (resting = the current phase is a rest)
 *   running | resting -pause-> paused -resume-> running | resting
 *   any non-terminal -finish-> finishing -markSaved-> saved      (the last phase done also closes by itself: "completed")
 *   any non-terminal | finishing -discard(confirm)-> discarded   (never saved)
 *
 * A phase with a duration (timed interval, hold, rest, EMOM minute, AMRAP) ends by itself when its time runs out:
 * `settle` applies those expiries in order, at the exact instant they happened, and `apply` settles before every event.
 * Reps are never counted by sensors: the athlete confirms a set (one tap, pre-filled with the plan) and may correct it.
 * `toSavedSession` is the only way out to storage and it never drops work: unfinished and skipped sets stay in the session, marked.
 */

export const LIVE_LIMITS = { maxPhases: 2000, maxSeconds: 86400, maxReps: 10000, maxKg: 1000 } as const;

export type PhaseKind = "interval" | "set" | "hold" | "rest" | "emom-round" | "amrap";

export type Phase = Readonly<{
  index: number;
  kind: PhaseKind;
  label?: string;
  /** Timed phases only: they end by themselves. Distance intervals and rep sets are ended by the athlete. */
  durationSeconds?: number;
  distanceMeters?: number;
  target?: IntensityTarget;
  ramp?: Readonly<{ from: number; to: number }>;
  reps?: number;
  load?: StrengthLoad;
  rir?: number;
  setNumber?: number;
  setCount?: number;
  /** Innermost repeat or circuit round, 1-based. */
  round?: Readonly<{ index: number; of: number }>;
  /** AMRAP: what one round contains. */
  items?: readonly Readonly<{ label: string; reps?: number }>[];
  /** EMOM: a minute of the block that is planned rest. It is not a set. */
  restMinute?: true;
}>;

export type LiveStatus = "ready" | "running" | "resting" | "paused" | "finishing" | "saved" | "discarded";
export type CloseReason = "completed" | "stopped-early";
export type PhaseOutcome = "done" | "skipped";
export type ResultSource = "user" | "timer";

/** What really happened, which may differ from the plan. Absent means not measured (null is not 0). */
export type LiveResult = Readonly<{ reps?: number; loadKg?: number; rir?: number; rpe?: number; seconds?: number; rounds?: number }>;

export type PhaseRecord = Readonly<{
  startedAtMs: number;
  endedAtMs?: number;
  outcome?: PhaseOutcome;
  source?: ResultSource;
  result?: LiveResult;
  /** A rest the athlete extended or shortened. */
  durationOverrideMs?: number;
}>;

export type PauseSpan = Readonly<{ fromMs: number; toMs?: number }>;

export type LiveState = Readonly<{
  version: 1;
  sessionId: string;
  title?: string;
  /** The sport of the plan the session comes from (the Compendium and intervals.icu key, e.g. «strength»); absent when it is not known. */
  sport?: string;
  status: LiveStatus;
  phases: readonly Phase[];
  startedAtMs: number;
  /** The latest instant an event was applied at: time never goes back. */
  clockMs: number;
  beganAtMs?: number;
  /** Index of the current phase; `phases.length` once the script is over. */
  cursor: number;
  /** One record per phase entered so far (`entries[i]` belongs to `phases[i]`). */
  entries: readonly PhaseRecord[];
  pauses: readonly PauseSpan[];
  closing?: Readonly<{ atMs: number; reason: CloseReason }>;
  discardedAtMs?: number;
}>;

export type LiveOptions = Readonly<{
  /** Identity of the session, chosen by the caller: the same id can never be saved twice. */
  sessionId: string;
  /** Rest after a strength set that declares none. Without it there is no rest phase. */
  defaultRestSeconds?: number;
  /** The sport of the planned workout this session carries out; without it the session has no energy estimate. */
  sport?: string;
}>;

export type LiveEvent =
  | Readonly<{ type: "begin" }>
  | Readonly<{ type: "completeSet"; reps?: number; loadKg?: number; rir?: number; rpe?: number; seconds?: number }>
  | Readonly<{ type: "completeRound" }>
  | Readonly<{ type: "skip" }>
  | Readonly<{ type: "extendRest"; seconds: number }>
  | Readonly<{ type: "shortenRest"; seconds: number }>
  | Readonly<{ type: "pause" }>
  | Readonly<{ type: "resume" }>
  | Readonly<{ type: "tick" }>
  | Readonly<{ type: "finish" }>
  | Readonly<{ type: "markSaved" }>
  | Readonly<{ type: "discard"; confirm: boolean }>;

export type LiveError =
  | Readonly<{ code: "illegal-transition"; status: LiveStatus; event: LiveEvent["type"] }>
  | Readonly<{ code: "wrong-phase"; phase: PhaseKind; event: LiveEvent["type"] }>
  | Readonly<{ code: "already-finished" }>
  | Readonly<{ code: "already-completed" }>
  | Readonly<{ code: "discard-not-confirmed" }>
  | Readonly<{ code: "discarded" }>
  | Readonly<{ code: "not-finished"; status: LiveStatus }>
  | Readonly<{ code: "invalid-result"; field: string }>
  | Readonly<{ code: "invalid-time" }>
  | Readonly<{ code: "time-went-backwards" }>
  | Readonly<{ code: "invalid-option"; field: string }>
  | Readonly<{ code: "empty-workout" }>
  | Readonly<{ code: "too-many-phases" }>;

// ------------------------------------------------------------------------------------------------ the timeline

type Flat = { phases: Phase[]; overflow: boolean };
type Round = Readonly<{ index: number; of: number }>;

const lower = (a: number, b: number): number => (a < b ? a : b);
const upper = (a: number, b: number): number => (a > b ? a : b);

function stepLabel(step: Step): string | undefined {
  if (step.kind === "strength") return step.exercise;
  if (step.kind === "interval") return step.label;
  return undefined;
}

function leaves(steps: readonly Step[], out: Step[]): void {
  for (const step of steps) {
    if (step.kind === "repeat" || step.kind === "circuit" || step.kind === "emom" || step.kind === "amrap") leaves(step.steps, out);
    else out.push(step);
  }
}

function push(flat: Flat, phase: Omit<Phase, "index">, round: Round | undefined): void {
  if (flat.phases.length >= LIVE_LIMITS.maxPhases) {
    flat.overflow = true;
    return;
  }
  flat.phases.push({ ...phase, ...(round !== undefined ? { round } : {}), index: flat.phases.length });
}

function flatten(steps: readonly Step[], flat: Flat, round: Round | undefined, defaultRest: number): void {
  for (const step of steps) {
    if (flat.overflow) return;
    switch (step.kind) {
      case "interval":
        push(
          flat,
          {
            kind: "interval",
            ...(step.label !== undefined ? { label: step.label } : {}),
            ...("seconds" in step.duration ? { durationSeconds: step.duration.seconds } : { distanceMeters: step.duration.meters }),
            ...(step.target !== undefined ? { target: step.target } : {}),
            ...(step.ramp !== undefined ? { ramp: step.ramp } : {}),
          },
          round,
        );
        break;
      case "rest":
        if (step.seconds > 0) push(flat, { kind: "rest", durationSeconds: step.seconds }, round);
        break;
      case "strength": {
        const rest = step.restSeconds ?? defaultRest;
        for (let n = 1; n <= step.sets && !flat.overflow; n++) {
          const timed = typeof step.reps !== "number";
          push(
            flat,
            {
              kind: timed ? "hold" : "set",
              label: step.exercise,
              ...(typeof step.reps === "number" ? { reps: step.reps } : { durationSeconds: step.reps.seconds }),
              ...(step.load !== undefined ? { load: step.load } : {}),
              ...(step.rir !== undefined ? { rir: step.rir } : {}),
              setNumber: n,
              setCount: step.sets,
            },
            round,
          );
          if (rest > 0) push(flat, { kind: "rest", durationSeconds: rest }, round);
        }
        break;
      }
      case "repeat":
      case "circuit": {
        const times = step.kind === "repeat" ? step.times : step.rounds;
        for (let n = 1; n <= times && !flat.overflow; n++) flatten(step.steps, flat, { index: n, of: times }, defaultRest);
        break;
      }
      case "emom": {
        const inner: Step[] = [];
        leaves(step.steps, inner);
        for (let minute = 0; minute < step.minutes && !flat.overflow; minute++) {
          const current = inner.length === 0 ? undefined : inner[minute % inner.length];
          const label = current === undefined ? undefined : stepLabel(current);
          push(
            flat,
            {
              kind: "emom-round",
              durationSeconds: 60,
              ...(label !== undefined ? { label } : {}),
              ...(current !== undefined && current.kind === "strength" && typeof current.reps === "number" ? { reps: current.reps } : {}),
              ...(current !== undefined && current.kind === "strength" && current.load !== undefined ? { load: current.load } : {}),
              ...(current === undefined || current.kind === "rest" ? { restMinute: true as const } : {}),
              setNumber: minute + 1,
              setCount: step.minutes,
            },
            round,
          );
        }
        break;
      }
      case "amrap": {
        const inner: Step[] = [];
        leaves(step.steps, inner);
        const items = inner.flatMap((leaf) => {
          if (leaf.kind === "rest") return [];
          return [{ label: stepLabel(leaf) ?? "", ...(leaf.kind === "strength" && typeof leaf.reps === "number" ? { reps: leaf.reps } : {}) }];
        });
        push(flat, { kind: "amrap", durationSeconds: step.minutes * 60, items }, round);
        break;
      }
    }
  }
}

const isWork = (phase: Phase): boolean => phase.kind !== "rest" && phase.restMinute !== true;

// -------------------------------------------------------------------------------------------------- time maths

/** Wall-clock instant at which `activeMs` of non-paused time have passed since `fromMs`; null while a pause is still open. */
function wallTimeAfter(pauses: readonly PauseSpan[], fromMs: number, activeMs: number): number | null {
  let cursor = fromMs;
  let remain = activeMs;
  for (const p of pauses) {
    if (p.toMs !== undefined && p.toMs <= cursor) continue;
    if (p.fromMs > cursor) {
      const gap = p.fromMs - cursor;
      if (remain <= gap) return cursor + remain;
      remain -= gap;
    }
    if (p.toMs === undefined) return null;
    cursor = p.toMs;
  }
  return cursor + remain;
}

/** Milliseconds between two instants that were not spent paused. */
function activeBetween(pauses: readonly PauseSpan[], fromMs: number, toMs: number): number {
  if (toMs <= fromMs) return 0;
  let total = toMs - fromMs;
  for (const p of pauses) {
    const overlap = lower(toMs, p.toMs ?? toMs) - upper(fromMs, p.fromMs);
    if (overlap > 0) total -= overlap;
  }
  return total;
}

function durationMs(phase: Phase, entry: PhaseRecord): number | null {
  if (entry.durationOverrideMs !== undefined) return entry.durationOverrideMs;
  return phase.durationSeconds === undefined ? null : phase.durationSeconds * 1000;
}

const isRunning = (state: LiveState): boolean => state.status === "running" || state.status === "resting";
const statusFor = (phase: Phase | undefined): LiveStatus => (phase !== undefined && phase.kind === "rest" ? "resting" : "running");

// -------------------------------------------------------------------------------------------------- transitions

function closeCurrent(state: LiveState, atMs: number, outcome: PhaseOutcome, source: ResultSource, result: LiveResult | undefined): LiveState {
  const entry = state.entries[state.cursor];
  if (entry === undefined) return state;
  const kept = result ?? entry.result;
  const closed: PhaseRecord = {
    startedAtMs: entry.startedAtMs,
    endedAtMs: atMs,
    outcome,
    source,
    ...(kept !== undefined ? { result: kept } : {}),
    ...(entry.durationOverrideMs !== undefined ? { durationOverrideMs: entry.durationOverrideMs } : {}),
  };
  const entries = [...state.entries.slice(0, state.cursor), closed];
  const cursor = state.cursor + 1;
  const next = state.phases[cursor];
  if (next === undefined) return { ...state, entries, cursor, status: "finishing", closing: { atMs, reason: "completed" } };
  return { ...state, entries: [...entries, { startedAtMs: atMs }], cursor, status: statusFor(next) };
}

/**
 * Applies, in order, every timed phase that ran out of time by `nowMs`, each at the instant it ended (the next phase starts there).
 * The time of a pause is not counted. Pure: calling it twice, or after a reload, gives the same state.
 */
export function settle(state: LiveState, nowMs: number): LiveState {
  let current = state;
  for (let guard = 0; guard <= state.phases.length && isRunning(current); guard++) {
    const phase = current.phases[current.cursor];
    const entry = current.entries[current.cursor];
    if (phase === undefined || entry === undefined) break;
    const total = durationMs(phase, entry);
    if (total === null) break;
    const end = wallTimeAfter(current.pauses, entry.startedAtMs, total);
    if (end === null || end > nowMs) break;
    const confirmed = phase.kind === "emom-round" && entry.result !== undefined;
    const result: LiveResult | undefined =
      phase.kind === "interval" || phase.kind === "hold" ? { seconds: total / 1000 } : phase.kind === "amrap" && entry.result === undefined ? { rounds: 0 } : undefined;
    current = closeCurrent(current, end, "done", confirmed ? "user" : "timer", result);
  }
  return current;
}

const fail = (error: LiveError): Result<never, LiveError> => err(error);

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isInt = (x: unknown, min: number, max: number): boolean => typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;

function validateOptions(options: LiveOptions): LiveError | null {
  if (typeof options.sessionId !== "string" || options.sessionId.length === 0) return { code: "invalid-option", field: "sessionId" };
  const d = options.defaultRestSeconds;
  if (d !== undefined && !(isNum(d) && d >= 0 && d <= LIVE_LIMITS.maxSeconds)) return { code: "invalid-option", field: "defaultRestSeconds" };
  if (options.sport !== undefined && (typeof options.sport !== "string" || options.sport.trim() === "")) return { code: "invalid-option", field: "sport" };
  return null;
}

/** A ready session for a workout: nothing runs until `begin`. The workout is only read. */
export function start(workout: Workout, nowMs: number, options: LiveOptions): Result<LiveState, LiveError> {
  if (!isNum(nowMs)) return fail({ code: "invalid-time" });
  const bad = validateOptions(options);
  if (bad !== null) return fail(bad);
  const flat: Flat = { phases: [], overflow: false };
  flatten(workout.steps, flat, undefined, options.defaultRestSeconds ?? 0);
  if (flat.overflow) return fail({ code: "too-many-phases" });
  const last = flat.phases[flat.phases.length - 1];
  if (last !== undefined && last.kind === "rest") flat.phases.pop();
  if (flat.phases.length === 0) return fail({ code: "empty-workout" });
  return ok({
    version: 1,
    sessionId: options.sessionId,
    ...(workout.title !== undefined ? { title: workout.title } : {}),
    ...(options.sport !== undefined ? { sport: options.sport.trim() } : {}),
    status: "ready",
    phases: flat.phases,
    startedAtMs: nowMs,
    clockMs: nowMs,
    cursor: 0,
    entries: [],
    pauses: [],
  });
}

type CompleteSet = Extract<LiveEvent, { type: "completeSet" }>;

function buildResult(event: CompleteSet, phase: Phase, entry: PhaseRecord, pauses: readonly PauseSpan[], nowMs: number): Result<LiveResult, LiveError> {
  if (event.reps !== undefined && !isInt(event.reps, 0, LIVE_LIMITS.maxReps)) return fail({ code: "invalid-result", field: "reps" });
  if (event.loadKg !== undefined && !(isNum(event.loadKg) && event.loadKg >= -LIVE_LIMITS.maxKg && event.loadKg <= LIVE_LIMITS.maxKg)) return fail({ code: "invalid-result", field: "loadKg" });
  if (event.rir !== undefined && !isInt(event.rir, 0, 10)) return fail({ code: "invalid-result", field: "rir" });
  if (event.rpe !== undefined && !(isNum(event.rpe) && event.rpe >= 0 && event.rpe <= 10)) return fail({ code: "invalid-result", field: "rpe" });
  if (event.seconds !== undefined && !(isNum(event.seconds) && event.seconds >= 0 && event.seconds <= LIVE_LIMITS.maxSeconds)) return fail({ code: "invalid-result", field: "seconds" });
  const reps = event.reps ?? phase.reps;
  const loadKg = event.loadKg ?? (phase.load !== undefined && "kg" in phase.load ? phase.load.kg : undefined);
  const rir = event.rir ?? phase.rir;
  const seconds = event.seconds ?? (phase.kind === "emom-round" ? undefined : activeBetween(pauses, entry.startedAtMs, nowMs) / 1000);
  return ok({
    ...(reps !== undefined ? { reps } : {}),
    ...(loadKg !== undefined ? { loadKg } : {}),
    ...(rir !== undefined ? { rir } : {}),
    ...(event.rpe !== undefined ? { rpe: event.rpe } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
  });
}

function closePauseAt(state: LiveState, nowMs: number): readonly PauseSpan[] {
  return state.pauses.map((p) => (p.toMs === undefined ? { fromMs: p.fromMs, toMs: nowMs } : p));
}

function illegal(state: LiveState, event: LiveEvent): Result<never, LiveError> {
  return fail({ code: "illegal-transition", status: state.status, event: event.type });
}

function replaceCurrent(state: LiveState, entry: PhaseRecord): readonly PhaseRecord[] {
  return [...state.entries.slice(0, state.cursor), entry];
}

function applyToPhase(state: LiveState, event: Exclude<LiveEvent, { type: "begin" | "pause" | "resume" | "tick" | "finish" | "markSaved" | "discard" }>, nowMs: number): Result<LiveState, LiveError> {
  if (!isRunning(state)) return illegal(state, event);
  const phase = state.phases[state.cursor];
  const entry = state.entries[state.cursor];
  if (phase === undefined || entry === undefined) return illegal(state, event);
  const wrong = (): Result<never, LiveError> => fail({ code: "wrong-phase", phase: phase.kind, event: event.type });
  switch (event.type) {
    case "skip":
      // Skipping an AMRAP ends the block early and keeps the rounds counted so far; anything else is marked skipped.
      return phase.kind === "amrap"
        ? ok(closeCurrent(state, nowMs, "done", "user", entry.result ?? { rounds: 0 }))
        : ok(closeCurrent(state, nowMs, "skipped", "user", undefined));
    case "completeRound":
      if (phase.kind !== "amrap") return wrong();
      return ok({ ...state, entries: replaceCurrent(state, { ...entry, result: { rounds: (entry.result?.rounds ?? 0) + 1 } }) });
    case "extendRest":
    case "shortenRest": {
      if (phase.kind !== "rest") return wrong();
      if (!isInt(event.seconds, 1, LIVE_LIMITS.maxSeconds)) return fail({ code: "invalid-result", field: "seconds" });
      const current = durationMs(phase, entry) ?? 0;
      const delta = event.seconds * 1000;
      // Shortening never ends a rest in the past: at the very least the time already rested is kept.
      const next = event.type === "extendRest" ? current + delta : upper(activeBetween(state.pauses, entry.startedAtMs, nowMs), current - delta);
      return ok(settle({ ...state, entries: replaceCurrent(state, { ...entry, durationOverrideMs: next }) }, nowMs));
    }
    case "completeSet": {
      if (phase.kind === "rest" || phase.kind === "amrap" || phase.restMinute === true) return wrong();
      if (phase.kind === "emom-round" && entry.result !== undefined) return fail({ code: "already-completed" });
      const result = buildResult(event, phase, entry, state.pauses, nowMs);
      if (!result.ok) return result;
      // An EMOM minute is confirmed but lasts its full minute: the rest of the minute is the rest.
      if (phase.kind === "emom-round") return ok({ ...state, entries: replaceCurrent(state, { ...entry, result: result.value }) });
      return ok(closeCurrent(state, nowMs, "done", "user", result.value));
    }
  }
}

function applySettled(state: LiveState, event: LiveEvent, nowMs: number): Result<LiveState, LiveError> {
  const status = state.status;
  switch (event.type) {
    case "tick":
      return ok(state);
    case "begin":
      if (status !== "ready") return illegal(state, event);
      return ok({ ...state, status: statusFor(state.phases[0]), beganAtMs: nowMs, cursor: 0, entries: [{ startedAtMs: nowMs }] });
    case "pause":
      if (!isRunning(state)) return illegal(state, event);
      return ok({ ...state, status: "paused", pauses: [...state.pauses, { fromMs: nowMs }] });
    case "resume":
      if (status !== "paused") return illegal(state, event);
      return ok({ ...state, status: statusFor(state.phases[state.cursor]), pauses: closePauseAt(state, nowMs) });
    case "finish": {
      if (status === "finishing" || status === "saved") return fail({ code: "already-finished" });
      if (status === "discarded") return illegal(state, event);
      const entry = state.entries[state.cursor];
      const entries = entry === undefined ? state.entries : replaceCurrent(state, { ...entry, endedAtMs: nowMs });
      return ok({ ...state, status: "finishing", entries, pauses: closePauseAt(state, nowMs), closing: { atMs: nowMs, reason: "stopped-early" } });
    }
    case "markSaved":
      return status === "finishing" ? ok({ ...state, status: "saved" }) : illegal(state, event);
    case "discard":
      if (event.confirm !== true) return fail({ code: "discard-not-confirmed" });
      if (status === "saved" || status === "discarded") return illegal(state, event);
      return ok({ ...state, status: "discarded", pauses: closePauseAt(state, nowMs), discardedAtMs: nowMs });
    default:
      return applyToPhase(state, event, nowMs);
  }
}

/**
 * The one transition function. Errors are values and never leave a half-changed state: on `err` the input is untouched.
 * `tick` is accepted and changes nothing (time comes from timestamps); use `settle` to see timed phases that already ended.
 */
export function apply(state: LiveState, event: LiveEvent, nowMs: number): Result<LiveState, LiveError> {
  if (!isNum(nowMs)) return fail({ code: "invalid-time" });
  if (event.type === "tick") return ok(state);
  if (nowMs < state.clockMs) return fail({ code: "time-went-backwards" });
  const result = applySettled(settle(state, nowMs), event, nowMs);
  return result.ok ? ok({ ...result.value, clockMs: nowMs }) : result;
}

// -------------------------------------------------------------------------------------------- derived, pure views

function instantOf(state: LiveState, nowMs: number): number {
  if (state.closing !== undefined) return state.closing.atMs;
  if (state.discardedAtMs !== undefined) return state.discardedAtMs;
  return upper(nowMs, state.clockMs);
}

/** The phase being lived now, after settling timed phases; null before `begin` and after the end. */
export function currentPhase(state: LiveState, nowMs: number): Phase | null {
  const s = settle(state, nowMs);
  return isRunning(s) || s.status === "paused" ? (s.phases[s.cursor] ?? null) : null;
}

/** Training time in seconds: from `begin`, pauses excluded, frozen when the session is closed. Never decreases, never exceeds the wall time. */
export function elapsedSeconds(state: LiveState, nowMs: number): number {
  const s = settle(state, nowMs);
  if (s.beganAtMs === undefined) return 0;
  return activeBetween(s.pauses, s.beganAtMs, instantOf(s, nowMs)) / 1000;
}

/** Seconds left in the current timed phase (frozen while paused); null for a phase the athlete ends, or when nothing is running. */
export function phaseRemainingSeconds(state: LiveState, nowMs: number): number | null {
  const s = settle(state, nowMs);
  if (!isRunning(s) && s.status !== "paused") return null;
  const phase = s.phases[s.cursor];
  const entry = s.entries[s.cursor];
  if (phase === undefined || entry === undefined) return null;
  const total = durationMs(phase, entry);
  if (total === null) return null;
  const left = total - activeBetween(s.pauses, entry.startedAtMs, upper(nowMs, s.clockMs));
  return (left > 0 ? left : 0) / 1000;
}

// ------------------------------------------------------------------------------------------------------ the cues

export type CueId = "phase-start" | "countdown-3" | "countdown-2" | "countdown-1" | "rest-end" | "halfway" | "last-set" | "finished";
export type Cue = Readonly<{ kind: "sound" | "voice"; id: CueId; atMs: number; text?: string }>;

const COUNTDOWN: readonly (readonly [CueId, number])[] = [
  ["countdown-3", 3],
  ["countdown-2", 2],
  ["countdown-1", 1],
];

/**
 * The signals that fall in (previousMs, nowMs] (or exactly at `nowMs` when there is no `previousMs`), sorted by time. Nothing is played here and
 * nothing is remembered: the UI passes the `nowMs` of its previous call and sets sound and voice volume separately.
 * Called twice for the same window it answers the same; called with `previousMs = nowMs` it answers nothing.
 */
export function cuesFor(state: LiveState, nowMs: number, previousMs?: number): Cue[] {
  const s = settle(state, nowMs);
  const out: Cue[] = [];
  const inWindow = (atMs: number): boolean => (previousMs === undefined ? atMs === nowMs : atMs > previousMs && atMs <= nowMs);
  const both = (id: CueId, atMs: number, text?: string): void => {
    if (!inWindow(atMs)) return;
    out.push({ kind: "sound", id, atMs });
    out.push({ kind: "voice", id, atMs, ...(text !== undefined ? { text } : {}) });
  };
  const work = s.phases.filter(isWork);
  const halfway = work.length >= 4 ? work[work.length >> 1] : undefined;
  const lastWork = work.length >= 2 ? work[work.length - 1] : undefined;
  for (let i = 0; i < s.entries.length; i++) {
    const phase = s.phases[i];
    const entry = s.entries[i];
    if (phase === undefined || entry === undefined) continue;
    // A phase that lasted no time (completed at the instant it began) is never announced: the next one is.
    const instant = entry.endedAtMs !== undefined && entry.endedAtMs === entry.startedAtMs;
    if (!instant) both("phase-start", entry.startedAtMs, phase.label);
    if (halfway === phase) both("halfway", entry.startedAtMs);
    if (lastWork === phase) both("last-set", entry.startedAtMs);
    const total = durationMs(phase, entry);
    if (total !== null) {
      for (const [id, secondsLeft] of COUNTDOWN) {
        if (total <= secondsLeft * 1000) continue;
        const at = wallTimeAfter(s.pauses, entry.startedAtMs, total - secondsLeft * 1000);
        if (at !== null && (entry.endedAtMs === undefined || at < entry.endedAtMs)) both(id, at);
      }
    }
    if (phase.kind === "rest" && entry.source === "timer" && entry.endedAtMs !== undefined) both("rest-end", entry.endedAtMs);
  }
  if (s.closing !== undefined) both("finished", s.closing.atMs);
  return out.sort((a, b) => a.atMs - b.atMs);
}

// ------------------------------------------------------------------------------------------------------ the session

export type SetOutcome = "done" | "skipped" | "partial" | "not-done";

/** One planned work phase and what became of it. Rests are not sets; their total time is `restSeconds` of the session. */
export type SessionSet = Readonly<{
  phase: Phase;
  outcome: SetOutcome;
  /** What the athlete really did; absent when nothing was measured. */
  result?: LiveResult;
  source?: ResultSource;
}>;

export type WorkoutSession = Readonly<{
  id: string;
  title?: string;
  /** What the session was (from its plan); the daily energy estimate picks the Compendium code from it. */
  sport?: string;
  startedAtMs: number;
  finishedAtMs: number;
  /** Training time without pauses. */
  activeSeconds: number;
  /** From `begin` to the end, pauses included. */
  totalSeconds: number;
  pausedSeconds: number;
  restSeconds: number;
  pauses: readonly Readonly<{ fromMs: number; toMs: number }>[];
  closeReason: CloseReason;
  sets: readonly SessionSet[];
  counts: Readonly<{ done: number; skipped: number; partial: number; notDone: number }>;
}>;

function outcomeOf(phase: Phase, entry: PhaseRecord | undefined): SetOutcome {
  if (entry === undefined) return "not-done";
  if (entry.outcome !== undefined) return entry.outcome;
  if (phase.kind === "emom-round" && entry.result !== undefined) return "done";
  // A phase entered at the very instant the session closed has not been started.
  return entry.endedAtMs === entry.startedAtMs && entry.result === undefined ? "not-done" : "partial";
}

/**
 * The only road to storage. Works for a finished session (`finishing` or `saved`): the same state always gives the same
 * session, with the same id, so saving twice cannot duplicate it. Nothing is lost: every planned work phase is listed.
 */
export function toSavedSession(state: LiveState): Result<WorkoutSession, LiveError> {
  if (state.status === "discarded") return fail({ code: "discarded" });
  if (state.closing === undefined || (state.status !== "finishing" && state.status !== "saved")) return fail({ code: "not-finished", status: state.status });
  const finishedAtMs = state.closing.atMs;
  const began = state.beganAtMs;
  const activeMs = began === undefined ? 0 : activeBetween(state.pauses, began, finishedAtMs);
  const totalMs = began === undefined ? 0 : finishedAtMs - began;
  const counts = { done: 0, skipped: 0, partial: 0, notDone: 0 };
  const sets: SessionSet[] = [];
  let restMs = 0;
  for (const phase of state.phases) {
    const entry = state.entries[phase.index];
    if (!isWork(phase)) {
      if (phase.kind === "rest" && entry !== undefined && entry.endedAtMs !== undefined) restMs += activeBetween(state.pauses, entry.startedAtMs, entry.endedAtMs);
      continue;
    }
    const outcome = outcomeOf(phase, entry);
    if (outcome === "done") counts.done++;
    else if (outcome === "skipped") counts.skipped++;
    else if (outcome === "partial") counts.partial++;
    else counts.notDone++;
    let result = entry?.result;
    if (outcome === "partial" && entry !== undefined && phase.kind !== "amrap" && phase.kind !== "emom-round" && entry.endedAtMs !== undefined) {
      result = { ...(result ?? {}), seconds: activeBetween(state.pauses, entry.startedAtMs, entry.endedAtMs) / 1000 };
    }
    sets.push({ phase, outcome, ...(result !== undefined ? { result } : {}), ...(entry?.source !== undefined ? { source: entry.source } : {}) });
  }
  return ok({
    id: state.sessionId,
    ...(state.title !== undefined ? { title: state.title } : {}),
    ...(state.sport !== undefined ? { sport: state.sport } : {}),
    startedAtMs: began ?? state.startedAtMs,
    finishedAtMs,
    activeSeconds: activeMs / 1000,
    totalSeconds: totalMs / 1000,
    pausedSeconds: (totalMs - activeMs) / 1000,
    restSeconds: restMs / 1000,
    pauses: state.pauses.flatMap((p) => (p.toMs === undefined ? [] : [{ fromMs: p.fromMs, toMs: p.toMs }])),
    closeReason: state.closing.reason,
    sets,
    counts,
  });
}

// ---------------------------------------------------------------------------------- reading a stored session back

export type SessionError = Readonly<{ code: "invalid-session"; field: string; reason: string }>;

const SET_OUTCOMES: readonly SetOutcome[] = ["done", "skipped", "partial", "not-done"];
const SESSION_EPSILON_SECONDS = 1e-6;
const gap = (a: number, b: number): number => (a > b ? a - b : b - a);

/**
 * Checks a session that comes back from storage (or a backup) against what `toSavedSession` guarantees, so a
 * corrupted one is refused instead of poisoning the history: finite non-negative times, a finish that does not
 * precede the start, pauses inside the session, durations that add up and counts that match the listed sets.
 */
export function createWorkoutSession(input: WorkoutSession): Result<WorkoutSession, SessionError> {
  const bad = (field: string, reason: string): Result<WorkoutSession, SessionError> => err({ code: "invalid-session", field, reason });
  if (input.id.length === 0) return bad("id", "empty");
  if (input.sport !== undefined && (typeof input.sport !== "string" || input.sport.trim() === "")) return bad("sport", "blank");
  const times: readonly (readonly [string, number])[] = [
    ["startedAtMs", input.startedAtMs],
    ["finishedAtMs", input.finishedAtMs],
  ];
  for (const [field, value] of times) if (!Number.isFinite(value) || value < 0) return bad(field, "not a valid instant");
  if (input.finishedAtMs < input.startedAtMs) return bad("finishedAtMs", "before the start");
  const durations: readonly (readonly [string, number])[] = [
    ["activeSeconds", input.activeSeconds],
    ["totalSeconds", input.totalSeconds],
    ["pausedSeconds", input.pausedSeconds],
    ["restSeconds", input.restSeconds],
  ];
  for (const [field, value] of durations) if (!Number.isFinite(value) || value < 0) return bad(field, "not a valid duration");
  if (input.totalSeconds > LIVE_LIMITS.maxSeconds * 7) return bad("totalSeconds", "implausibly long");
  if (gap(input.activeSeconds + input.pausedSeconds, input.totalSeconds) > SESSION_EPSILON_SECONDS) return bad("totalSeconds", "active plus paused time does not add up");
  if (gap((input.finishedAtMs - input.startedAtMs) / 1000, input.totalSeconds) > SESSION_EPSILON_SECONDS && input.totalSeconds !== 0) return bad("totalSeconds", "does not match the start and finish");
  if (input.restSeconds > input.activeSeconds + SESSION_EPSILON_SECONDS) return bad("restSeconds", "more than the active time");
  let previousEnd = input.startedAtMs;
  for (const [i, pause] of input.pauses.entries()) {
    if (!Number.isFinite(pause.fromMs) || !Number.isFinite(pause.toMs) || pause.fromMs < previousEnd || pause.toMs < pause.fromMs || pause.toMs > input.finishedAtMs) return bad(`pauses.${i}`, "outside the session or out of order");
    previousEnd = pause.toMs;
  }
  if (input.sets.length > LIVE_LIMITS.maxPhases) return bad("sets", "too many");
  const counts = { done: 0, skipped: 0, partial: 0, notDone: 0 };
  for (const [i, set] of input.sets.entries()) {
    if (!SET_OUTCOMES.includes(set.outcome)) return bad(`sets.${i}.outcome`, "unknown outcome");
    if (set.outcome === "done") counts.done++;
    else if (set.outcome === "skipped") counts.skipped++;
    else if (set.outcome === "partial") counts.partial++;
    else counts.notDone++;
    const r = set.result;
    if (r !== undefined) {
      const fields: readonly (readonly [string, number | undefined, number])[] = [
        ["reps", r.reps, LIVE_LIMITS.maxReps],
        ["loadKg", r.loadKg, LIVE_LIMITS.maxKg],
        ["rir", r.rir, 10],
        ["rpe", r.rpe, 10],
        ["seconds", r.seconds, LIVE_LIMITS.maxSeconds],
        ["rounds", r.rounds, LIVE_LIMITS.maxReps],
      ];
      for (const [name, value, max] of fields) if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > max)) return bad(`sets.${i}.result.${name}`, "out of range");
    }
  }
  if (counts.done !== input.counts.done || counts.skipped !== input.counts.skipped || counts.partial !== input.counts.partial || counts.notDone !== input.counts.notDone) return bad("counts", "do not match the listed sets");
  return ok(input);
}
