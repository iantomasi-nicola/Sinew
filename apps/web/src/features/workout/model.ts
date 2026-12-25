import { ok, type Cue, type LiveError, type LiveEvent, type LiveState, type LiveStatus, type Phase, type PhaseRecord, type Result, type Workout } from "@sinew/domain";
import { apply, currentPhase, elapsedSeconds, phaseRemainingSeconds, settle, start, LIVE_LIMITS } from "@sinew/domain/live-workout";

/*
  The pure side of Workout Live in the app: a session is the state machine of the domain plus what the screen adds to
  it (an undo history and the last time the app was seen alive). Nothing here reads a clock or touches the browser: the
  caller passes the instant, so a session restored after a reload answers exactly like the one that never left memory.
*/

/** How many «undo the last action» steps are kept. */
export const UNDO_DEPTH = 20;

/** A cue older than this when it is noticed (a page that was in the background) is not played: a late beep is noise. */
export const CUE_MAX_LAG_MS = 1500;

/** Everything of a state that can change; the phases of a workout never do, so history does not copy them. */
export type Frame = Omit<LiveState, "phases">;

export interface Session {
  readonly state: LiveState;
  /** The state before each recent action, oldest first. */
  readonly undo: readonly Frame[];
}

export const isActive = (status: LiveStatus): boolean => status === "running" || status === "resting" || status === "paused";
export const isClosed = (status: LiveStatus): boolean => status === "finishing" || status === "saved" || status === "discarded";

/** The state without its phases (they never change during a session). */
function frameOf(state: LiveState): Frame {
  return Object.fromEntries(Object.entries(state).filter(([key]) => key !== "phases")) as Frame;
}

const restore = (state: LiveState, frame: Frame): LiveState => ({ ...frame, phases: state.phases });

/** The instant to apply an event at: the device clock, but never before what the session already knows. */
export const instantFor = (state: LiveState, deviceNowMs: number): number => (deviceNowMs > state.clockMs ? deviceNowMs : state.clockMs);

export type StartOptions = Readonly<{ sessionId: string; defaultRestSeconds?: number }>;

/** A ready session for a workout (nothing runs until `begin`). */
export function startSession(workout: Workout, nowMs: number, options: StartOptions): Result<Session, LiveError> {
  const made = start(workout, nowMs, options);
  return made.ok ? ok({ state: made.value, undo: [] }) : made;
}

/** Applies one event and remembers the state before it, so the last action can be undone. `tick` is not an action. */
export function step(session: Session, event: LiveEvent, nowMs: number): Result<Session, LiveError> {
  const next = apply(session.state, event, nowMs);
  if (!next.ok) return next;
  if (event.type === "tick") return ok({ state: next.value, undo: session.undo });
  return ok({ state: next.value, undo: [...session.undo, frameOf(session.state)].slice(-UNDO_DEPTH) });
}

/**
 * Takes the last action back: the session returns to the state before it and keeps running by the clock, as if the action
 * had never happened. `null` when that would change nothing: nothing to undo, or an end that came from the clock (the last
 * phase ran out), which would simply run out again. A last phase confirmed by the athlete CAN be undone.
 */
export function undoLast(session: Session, nowMs: number): Session | null {
  const frame = session.undo[session.undo.length - 1];
  if (frame === undefined) return null;
  const back: Session = { state: restore(session.state, frame), undo: session.undo.slice(0, -1) };
  if (session.state.status === "finishing" && settle(back.state, nowMs).status === "finishing") return null;
  return back;
}

export const canUndo = (session: Session, nowMs: number): boolean => undoLast(session, nowMs) !== null;

// ------------------------------------------------------------------------------------------------ the live view

export type LiveView = Readonly<{
  /** The instant the view is of. */
  atMs: number;
  status: LiveStatus;
  /** The state with the timed phases that already ran out applied. */
  settled: LiveState;
  phase: Phase | null;
  entry: PhaseRecord | undefined;
  /** The phase after this one, rests included; null on the last. */
  next: Phase | null;
  /** Seconds left of a timed phase; null when the athlete ends the phase. */
  remainingSeconds: number | null;
  /** 0..1 for a timed phase. */
  progress: number | null;
  /** Training time, pauses excluded. */
  elapsedSeconds: number;
  /** Work phases closed so far and in all (rests do not count). */
  workDone: number;
  workTotal: number;
  /** AMRAP: rounds counted so far; null outside an AMRAP. */
  rounds: number | null;
  /** EMOM: the minute was confirmed. */
  confirmed: boolean;
}>;

const isWork = (phase: Phase): boolean => phase.kind !== "rest" && phase.restMinute !== true;

export function liveView(state: LiveState, nowMs: number): LiveView {
  const settled = settle(state, nowMs);
  const phase = currentPhase(settled, nowMs);
  const entry = phase === null ? undefined : settled.entries[phase.index];
  const remaining = phaseRemainingSeconds(settled, nowMs);
  const override = entry?.durationOverrideMs;
  const total = override !== undefined ? override / 1000 : phase?.durationSeconds;
  const progress = remaining !== null && total !== undefined && total > 0 ? Math.min(1, Math.max(0, (total - remaining) / total)) : null;
  let workDone = 0;
  let workTotal = 0;
  for (const p of settled.phases) {
    if (!isWork(p)) continue;
    workTotal++;
    if (settled.entries[p.index]?.endedAtMs !== undefined && p.index < settled.cursor) workDone++;
  }
  return {
    atMs: nowMs,
    status: settled.status,
    settled,
    phase,
    entry,
    next: phase === null ? null : (settled.phases[phase.index + 1] ?? null),
    remainingSeconds: remaining,
    progress,
    elapsedSeconds: elapsedSeconds(settled, nowMs),
    workDone,
    workTotal,
    rounds: phase?.kind === "amrap" ? (entry?.result?.rounds ?? 0) : null,
    confirmed: phase?.kind === "emom-round" && entry?.result !== undefined,
  };
}

// ---------------------------------------------------------------------------------------- what to ask of the athlete

/** What a set screen starts with: the plan, except that the load of the previous set of the same exercise wins (the athlete just changed it). */
export type SetDefaults = Readonly<{ reps: number | null; kg: number | null }>;

export function setDefaults(state: LiveState, phase: Phase): SetDefaults {
  const planned = phase.load !== undefined && "kg" in phase.load ? phase.load.kg : null;
  let kg = planned;
  if (phase.label !== undefined) {
    for (let i = phase.index - 1; i >= 0; i--) {
      const before = state.phases[i];
      const record = state.entries[i];
      if (before?.label !== phase.label || before.kind !== phase.kind) continue;
      const done = record?.result?.loadKg;
      if (record?.outcome === "done" && done !== undefined) {
        kg = done;
        break;
      }
    }
  }
  return { reps: phase.reps ?? null, kg };
}

export type Parsed = Readonly<{ kind: "empty" }> | Readonly<{ kind: "value"; value: number }> | Readonly<{ kind: "invalid" }>;

/** Digits as typed on a phone: a comma or a dot for the decimals. Empty is «not measured», never zero. */
function parseNumber(text: string, integer: boolean, max: number): Parsed {
  const clean = text.trim().replace(",", ".");
  if (clean === "") return { kind: "empty" };
  if (!/^\d+(\.\d+)?$/.test(clean)) return { kind: "invalid" };
  const value = Number(clean);
  if (!Number.isFinite(value) || value > max || (integer && !Number.isInteger(value))) return { kind: "invalid" };
  return { kind: "value", value };
}

export const parseReps = (text: string): Parsed => parseNumber(text, true, LIVE_LIMITS.maxReps);
export const parseKg = (text: string): Parsed => parseNumber(text, false, LIVE_LIMITS.maxKg);

/** The text a number takes in a field: plain digits with a comma in Italian, no trailing zeros. */
export function numberText(value: number | null, decimalComma: boolean): string {
  if (value === null) return "";
  const text = String(Math.round(value * 100) / 100);
  return decimalComma ? text.replace(".", ",") : text;
}

/** One step of a stepper: the new text, never below zero. «Less» on an empty field leaves it empty (not measured is not zero); on something unreadable it changes nothing. */
export function nudge(text: string, delta: number, integer: boolean, decimalComma: boolean): string {
  const parsed = integer ? parseReps(text) : parseKg(text);
  if (parsed.kind === "invalid" || (parsed.kind === "empty" && delta < 0)) return text;
  const base = parsed.kind === "value" ? parsed.value : 0;
  const next = Math.max(0, Math.round((base + delta) * 100) / 100);
  return numberText(next, decimalComma);
}

// --------------------------------------------------------------------------------------------------------- the clock

/** «M:SS» (or «H:MM:SS»). A countdown rounds up, so it reads 0:01 until the very end; an elapsed time rounds down. */
export function formatClock(seconds: number, direction: "down" | "up"): string {
  const whole = Math.max(0, direction === "down" ? Math.ceil(seconds - 1e-9) : Math.floor(seconds + 1e-9));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${String(h)}:${two(m)}:${two(s)}` : `${String(m)}:${two(s)}`;
}

// ------------------------------------------------------------------------------------------------------- the cues

export type SpeechWords = Readonly<{
  go: string;
  rest: string;
  restEnd: string;
  halfway: string;
  lastSet: string;
  finished: string;
  countdown: readonly [string, string, string];
}>;

/** What the voice says for a cue; null when it says nothing. */
export function speechFor(state: LiveState, cue: Cue, words: SpeechWords): string | null {
  switch (cue.id) {
    case "countdown-3":
      return words.countdown[0];
    case "countdown-2":
      return words.countdown[1];
    case "countdown-1":
      return words.countdown[2];
    case "rest-end":
      return words.restEnd;
    case "halfway":
      return words.halfway;
    case "last-set":
      return words.lastSet;
    case "finished":
      return words.finished;
    case "phase-start": {
      const index = state.entries.findIndex((e) => e.startedAtMs === cue.atMs);
      const phase = index < 0 ? undefined : state.phases[index];
      if (phase?.kind === "rest") return words.rest;
      return cue.text ?? words.go;
    }
  }
}
