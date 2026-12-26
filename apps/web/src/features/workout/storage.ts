import type { LiveState } from "@sinew/domain";
import { z } from "zod";
import type { Frame, Session } from "./model";

/*
  What Workout Live keeps on the device so that nothing is lost when the screen locks, the page is reloaded or the
  browser kills the tab: the session in progress (the state of the domain machine, which is plain JSON, plus the
  undo history), the time the app was last seen alive, the signals the person chose and the script being typed.
  Everything that comes back from storage goes through a schema; what does not fit is ignored, never a blank page.
*/

export const SESSION_KEY = "sinew.workout.session.v1";
export const SEEN_KEY = "sinew.workout.seen.v1";
export const PREFS_KEY = "sinew.workout.signals.v1";
export const SCRIPT_KEY = "sinew.workout.script.v1";

const Num = z.number().finite();
const NonNegative = Num.nonnegative();
const Zone = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7)]);

const PhaseSchema = z.object({
  index: z.number().int().nonnegative(),
  kind: z.enum(["interval", "set", "hold", "rest", "emom-round", "amrap"]),
  label: z.string().optional(),
  durationSeconds: NonNegative.optional(),
  distanceMeters: NonNegative.optional(),
  target: z.union([z.object({ zone: Zone }), z.object({ percent: Num, of: z.enum(["ftp", "pace", "hr"]) }), z.object({ rpe: Num })]).optional(),
  ramp: z.object({ from: Num, to: Num }).optional(),
  reps: NonNegative.optional(),
  load: z.union([z.object({ kg: NonNegative }), z.object({ percentOf1RM: NonNegative }), z.object({ bodyweight: z.literal(true) })]).optional(),
  rir: NonNegative.optional(),
  setNumber: z.number().int().positive().optional(),
  setCount: z.number().int().positive().optional(),
  round: z.object({ index: z.number().int().positive(), of: z.number().int().positive() }).optional(),
  items: z.array(z.object({ label: z.string(), reps: NonNegative.optional() })).optional(),
  restMinute: z.literal(true).optional(),
});

const EntrySchema = z.object({
  startedAtMs: Num,
  endedAtMs: Num.optional(),
  outcome: z.enum(["done", "skipped"]).optional(),
  source: z.enum(["user", "timer"]).optional(),
  result: z.object({ reps: NonNegative.optional(), loadKg: Num.optional(), rir: NonNegative.optional(), rpe: NonNegative.optional(), seconds: NonNegative.optional(), rounds: NonNegative.optional() }).optional(),
  durationOverrideMs: NonNegative.optional(),
});

const FrameShape = {
  version: z.literal(1),
  sessionId: z.string().min(1),
  title: z.string().optional(),
  sport: z.string().optional(),
  status: z.enum(["ready", "running", "resting", "paused", "finishing", "saved", "discarded"]),
  startedAtMs: Num,
  clockMs: Num,
  beganAtMs: Num.optional(),
  cursor: z.number().int().nonnegative(),
  entries: z.array(EntrySchema),
  pauses: z.array(z.object({ fromMs: Num, toMs: Num.optional() })),
  closing: z.object({ atMs: Num, reason: z.enum(["completed", "stopped-early"]) }).optional(),
  discardedAtMs: Num.optional(),
};

const FrameSchema = z.object(FrameShape);
const StateSchema = z.object({ ...FrameShape, phases: z.array(PhaseSchema).min(1).max(2000) });
const SessionSchema = z.object({ v: z.literal(1), state: StateSchema, undo: z.array(FrameSchema).max(100) });

/**
 * A session that passed the schema. JSON never carries `undefined`, so a parsed object is exactly a `LiveState`; the
 * only difference is how TypeScript spells «absent» for optional fields, hence the cast (a round-trip test pins it).
 */
function sessionOf(data: z.infer<typeof SessionSchema>): Session {
  return { state: data.state as unknown as LiveState, undo: data.undo as unknown as readonly Frame[] };
}

/**
 * The same session, in memory, for as long as the page lives: a device that refuses to store it (full, blocked) still
 * lets the screens hand it over and keep it while the page is open.
 */
let memory: Session | null = null;

/** The session in progress, or `null` (nothing stored, blocked storage, or something that is not a session). */
export function loadSession(): Session | null {
  if (memory !== null) return memory;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw === null) return null;
    const parsed = SessionSchema.safeParse(JSON.parse(raw));
    memory = parsed.success ? sessionOf(parsed.data) : null;
    return memory;
  } catch {
    return null;
  }
}

/** Keeps the session; `false` when the device refused (full or blocked), so the screen can say it will not survive a reload. */
export function saveSession(session: Session): boolean {
  memory = session;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ v: 1, state: session.state, undo: session.undo }));
    return true;
  } catch {
    return false;
  }
}

export function clearSession(): void {
  memory = null;
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(SEEN_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** The last instant the app was seen alive during the session (device clock); `null` when unknown. */
export function loadSeen(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveSeen(ms: number): void {
  try {
    localStorage.setItem(SEEN_KEY, String(ms));
  } catch {
    // The resume screen then simply has no «last seen» time.
  }
}

// ------------------------------------------------------------------------------------------------------ the signals

export type Signals = Readonly<{
  sound: boolean;
  vibration: boolean;
  voice: boolean;
  /** 0..1, separate for the beeps and for the voice. */
  soundVolume: number;
  voiceVolume: number;
}>;

export const DEFAULT_SIGNALS: Signals = { sound: true, vibration: true, voice: false, soundVolume: 0.6, voiceVolume: 1 };

const SignalsSchema = z.object({ sound: z.boolean(), vibration: z.boolean(), voice: z.boolean(), soundVolume: z.number().min(0).max(1), voiceVolume: z.number().min(0).max(1) });

export function loadSignals(): Signals {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw === null) return DEFAULT_SIGNALS;
    const parsed = SignalsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SIGNALS;
  } catch {
    return DEFAULT_SIGNALS;
  }
}

export function saveSignals(signals: Signals): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(signals));
  } catch {
    // The choice still applies until the page is closed.
  }
}

// ------------------------------------------------------------------------------------------------------ the script

export function loadScript(): string {
  try {
    const raw = localStorage.getItem(SCRIPT_KEY);
    return raw === null ? "" : raw.slice(0, 20_000);
  } catch {
    return "";
  }
}

export function saveScript(text: string): void {
  try {
    if (text === "") localStorage.removeItem(SCRIPT_KEY);
    else localStorage.setItem(SCRIPT_KEY, text);
  } catch {
    // The draft is lost on reload, nothing else.
  }
}
