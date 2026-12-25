import type { CustomExercise } from "./customexercise";
import type { WorkoutSession } from "./liveworkout";

/**
 * The exercise history, read from the finished live sessions (the only place where a strength set is recorded). An exercise is the
 * label of a work phase («Pull-up»); two spellings that differ only in case, accents or spaces are one exercise. Nothing is estimated:
 * a set counts with what the person recorded, and a missing number stays missing (never 0). Pure: nothing here writes.
 */

/** The identity of an exercise: lower case, no accents, single spaces. Empty when the name has no letters or digits. */
export function exerciseKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** One set that was done (not skipped, not abandoned) of a named exercise. */
export type ExerciseSet = Readonly<{
  key: string;
  name: string;
  sessionId: string;
  atMs: number;
  /** Position inside the session (1-based), as planned. */
  setNumber: number;
  reps?: number;
  /** The load recorded for the set: added kilograms for calisthenics, bar load for gym lifts. */
  loadKg?: number;
  rir?: number;
  rpe?: number;
  /** A hold: how long it lasted. */
  seconds?: number;
}>;

/** Every done set of every named exercise, oldest session first. */
export function exerciseSets(sessions: readonly WorkoutSession[]): readonly ExerciseSet[] {
  const out: ExerciseSet[] = [];
  const ordered = [...sessions].sort((a, b) => a.startedAtMs - b.startedAtMs || a.id.localeCompare(b.id));
  for (const session of ordered) {
    for (const [i, set] of session.sets.entries()) {
      if (set.outcome !== "done") continue;
      if (set.phase.kind !== "set" && set.phase.kind !== "hold") continue;
      const name = set.phase.label?.trim() ?? "";
      const key = exerciseKey(name);
      if (key === "") continue;
      const r = set.result;
      out.push({
        key,
        name,
        sessionId: session.id,
        atMs: session.startedAtMs,
        setNumber: set.phase.setNumber ?? i + 1,
        ...(r?.reps !== undefined ? { reps: r.reps } : {}),
        ...(r?.loadKg !== undefined ? { loadKg: r.loadKg } : {}),
        ...(r?.rir !== undefined ? { rir: r.rir } : {}),
        ...(r?.rpe !== undefined ? { rpe: r.rpe } : {}),
        ...(r?.seconds !== undefined ? { seconds: r.seconds } : {}),
      });
    }
  }
  return out;
}

/** What one exercise looked like in one session. */
export type ExerciseSession = Readonly<{
  sessionId: string;
  atMs: number;
  sets: readonly ExerciseSet[];
  /** The heaviest set, ties to the most repetitions; the set that best tells how the session went. */
  top: ExerciseSet;
  totalReps: number | null;
  /** Σ reps × load over the sets that recorded both; `null` when none did (not 0). */
  volumeKg: number | null;
}>;

function heavier(a: ExerciseSet, b: ExerciseSet): boolean {
  const la = a.loadKg ?? -1;
  const lb = b.loadKg ?? -1;
  if (la !== lb) return la > lb;
  const ra = a.reps ?? a.seconds ?? -1;
  const rb = b.reps ?? b.seconds ?? -1;
  return ra > rb;
}

/** The sessions of one exercise, newest first. */
export function exerciseSessions(sets: readonly ExerciseSet[], key: string): readonly ExerciseSession[] {
  const bySession = new Map<string, ExerciseSet[]>();
  for (const s of sets) if (s.key === key) bySession.set(s.sessionId, [...(bySession.get(s.sessionId) ?? []), s]);
  const out: ExerciseSession[] = [];
  for (const [sessionId, group] of bySession) {
    const first = group[0];
    if (first === undefined) continue;
    const top = group.reduce((best, s) => (heavier(s, best) ? s : best), first);
    const withReps = group.filter((s) => s.reps !== undefined);
    const withBoth = group.filter((s) => s.reps !== undefined && s.loadKg !== undefined);
    out.push({
      sessionId,
      atMs: first.atMs,
      sets: group,
      top,
      totalReps: withReps.length === 0 ? null : withReps.reduce((n, s) => n + (s.reps ?? 0), 0),
      volumeKg: withBoth.length === 0 ? null : withBoth.reduce((n, s) => n + (s.reps ?? 0) * (s.loadKg ?? 0), 0),
    });
  }
  return out.sort((a, b) => b.atMs - a.atMs || a.sessionId.localeCompare(b.sessionId));
}

/**
 * An exercise in the library: how often and when it was done, and (when the person added it) what they said about it. An exercise
 * that was never done has `lastAtMs: null` (not 0): it only exists as a custom one.
 */
export type LibraryEntry = Readonly<{
  key: string;
  name: string;
  sessions: number;
  sets: number;
  lastAtMs: number | null;
  custom?: CustomExercise;
}>;

/**
 * Every exercise of the library: the ones seen in the history (most recently done first, the name of the latest set) followed by the
 * custom ones never done (by name). A custom exercise with the same identity as a done one is the same entry and brings its details.
 */
export function exerciseLibrary(sets: readonly ExerciseSet[], custom: readonly CustomExercise[] = []): readonly LibraryEntry[] {
  const map = new Map<string, { name: string; sessions: Set<string>; sets: number; lastAtMs: number }>();
  for (const s of sets) {
    const e = map.get(s.key) ?? { name: s.name, sessions: new Set<string>(), sets: 0, lastAtMs: -1 };
    e.sessions.add(s.sessionId);
    e.sets += 1;
    if (s.atMs >= e.lastAtMs) {
      e.lastAtMs = s.atMs;
      e.name = s.name;
    }
    map.set(s.key, e);
  }
  const details = new Map<string, CustomExercise>();
  for (const c of custom) details.set(exerciseKey(c.name), c);
  const done = [...map.entries()]
    .map(([key, e]): LibraryEntry => ({ key, name: e.name, sessions: e.sessions.size, sets: e.sets, lastAtMs: e.lastAtMs, ...(details.has(key) ? { custom: details.get(key) as CustomExercise } : {}) }))
    .sort((a, b) => (b.lastAtMs ?? 0) - (a.lastAtMs ?? 0) || a.key.localeCompare(b.key));
  const never = [...details.entries()]
    .filter(([key]) => !map.has(key))
    .map(([key, c]): LibraryEntry => ({ key, name: c.name, sessions: 0, sets: 0, lastAtMs: null, custom: c }))
    .sort((a, b) => a.key.localeCompare(b.key));
  return [...done, ...never];
}

/** The personal bests of one exercise, every one a recorded set (never an estimate: SCI-TR-04). */
export type ExerciseBests = Readonly<{
  /** The heaviest load with its repetitions. */
  heaviest: ExerciseSet | null;
  /** The most repetitions in one set, at any load. */
  mostReps: ExerciseSet | null;
  /** The longest hold. */
  longestHold: ExerciseSet | null;
}>;

export function exerciseBests(sets: readonly ExerciseSet[], key: string): ExerciseBests {
  let heaviest: ExerciseSet | null = null;
  let mostReps: ExerciseSet | null = null;
  let longestHold: ExerciseSet | null = null;
  for (const s of sets) {
    if (s.key !== key) continue;
    if (s.loadKg !== undefined && s.reps !== undefined && s.loadKg > 0 && (heaviest === null || heavier(s, heaviest))) heaviest = s;
    if (s.reps !== undefined && (mostReps === null || s.reps > (mostReps.reps ?? 0))) mostReps = s;
    if (s.reps === undefined && s.seconds !== undefined && (longestHold === null || s.seconds > (longestHold.seconds ?? 0))) longestHold = s;
  }
  return { heaviest, mostReps, longestHold };
}

// ------------------------------------------------------------------------------------------------------------- stats

/** The windows of the statistics, in weeks (SNW-063). */
export const STATS_WEEKS = [1, 2, 4, 6, 12] as const;
export type StatsWeeks = (typeof STATS_WEEKS)[number];

export type ExerciseTotal = Readonly<{ key: string; name: string; sets: number; reps: number | null; volumeKg: number | null }>;

export type StrengthStats = Readonly<{
  sessions: number;
  sets: number;
  reps: number | null;
  volumeKg: number | null;
  /** Largest volume first, then most sets. */
  exercises: readonly ExerciseTotal[];
}>;

const WEEK_MS = 7 * 24 * 3600 * 1000;

/** The strength totals of the `weeks` weeks (a whole number from `STATS_WEEKS`, or any length a screen asks for) that end at `nowMs` (the window is `weeks × 7` days, sessions at the end included). */
export function strengthStats(sets: readonly ExerciseSet[], weeks: number, nowMs: number): StrengthStats {
  const from = nowMs - weeks * WEEK_MS;
  const inside = sets.filter((s) => s.atMs > from && s.atMs <= nowMs);
  const sessions = new Set(inside.map((s) => s.sessionId)).size;
  const sum = (items: readonly ExerciseSet[], f: (s: ExerciseSet) => number | null): number | null => {
    let total: number | null = null;
    for (const s of items) {
      const v = f(s);
      if (v !== null) total = (total ?? 0) + v;
    }
    return total;
  };
  const reps = (s: ExerciseSet): number | null => s.reps ?? null;
  const volume = (s: ExerciseSet): number | null => (s.reps !== undefined && s.loadKg !== undefined ? s.reps * s.loadKg : null);
  const groups = new Map<string, ExerciseSet[]>();
  for (const s of inside) groups.set(s.key, [...(groups.get(s.key) ?? []), s]);
  const exercises = [...groups.entries()].map(([key, group]): ExerciseTotal => {
    const last = group[group.length - 1];
    return { key, name: last?.name ?? key, sets: group.length, reps: sum(group, reps), volumeKg: sum(group, volume) };
  });
  exercises.sort((a, b) => (b.volumeKg ?? -1) - (a.volumeKg ?? -1) || b.sets - a.sets || a.key.localeCompare(b.key));
  return { sessions, sets: inside.length, reps: sum(inside, reps), volumeKg: sum(inside, volume), exercises };
}
