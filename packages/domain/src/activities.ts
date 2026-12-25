import { addDays, daysBetween, isIsoDate, isMonday, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * Activities actually done, whatever recorded them. Pure arithmetic over what was recorded:
 * no physiological formula, no estimate. One real session counts once, however many sources saw it.
 * A missing measurement is `undefined`, never zero.
 */
export type ActivityError =
  | "invalid-id"
  | "invalid-source"
  | "invalid-sport"
  | "invalid-day"
  | "invalid-start"
  | "invalid-duration"
  | "invalid-distance"
  | "invalid-elevation"
  | "invalid-heart-rate"
  | "invalid-energy"
  | "invalid-external-id"
  | "invalid-overlap-share"
  | "invalid-priority"
  | "invalid-goal"
  | "invalid-range"
  | "range-too-long"
  | "not-monday";

export const ACTIVITY_SOURCES = ["manual", "intervals", "watch", "app"] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

export type Activity = Readonly<{
  id: string;
  source: ActivitySource;
  sport: string;
  day: IsoDate;
  /** Minutes from midnight, 0..1439. Without it the session cannot be matched against others. */
  startMinute?: number;
  durationSeconds: number;
  distanceMeters?: number;
  elevationGainMeters?: number;
  avgHeartRate?: number;
  energyKcal?: number;
  /** The session's id on the service that recorded it (intervals.icu), to open its detail there; absent for local sessions. */
  externalId?: string;
}>;

export type ActivityInput = Activity;

function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function nonNegative(value: unknown): boolean {
  return finite(value) && value >= 0;
}

export function createActivity(input: ActivityInput): Result<Activity, ActivityError> {
  if (blank(input.id)) return err("invalid-id");
  if (!(ACTIVITY_SOURCES as readonly unknown[]).includes(input.source)) return err("invalid-source");
  if (blank(input.sport)) return err("invalid-sport");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (input.startMinute !== undefined && (!Number.isInteger(input.startMinute) || input.startMinute < 0 || input.startMinute > 1439)) {
    return err("invalid-start");
  }
  if (!finite(input.durationSeconds) || !(input.durationSeconds > 0)) return err("invalid-duration");
  if (input.distanceMeters !== undefined && !nonNegative(input.distanceMeters)) return err("invalid-distance");
  if (input.elevationGainMeters !== undefined && !nonNegative(input.elevationGainMeters)) return err("invalid-elevation");
  if (input.avgHeartRate !== undefined && (!finite(input.avgHeartRate) || input.avgHeartRate < 30 || input.avgHeartRate > 250)) {
    return err("invalid-heart-rate");
  }
  if (input.energyKcal !== undefined && !nonNegative(input.energyKcal)) return err("invalid-energy");
  if (input.externalId !== undefined && (blank(input.externalId) || input.externalId.length > 64)) return err("invalid-external-id");
  return ok(Object.freeze({
    id: input.id,
    source: input.source,
    sport: input.sport,
    day: input.day,
    ...(input.startMinute === undefined ? {} : { startMinute: input.startMinute }),
    durationSeconds: input.durationSeconds,
    ...(input.distanceMeters === undefined ? {} : { distanceMeters: input.distanceMeters }),
    ...(input.elevationGainMeters === undefined ? {} : { elevationGainMeters: input.elevationGainMeters }),
    ...(input.avgHeartRate === undefined ? {} : { avgHeartRate: input.avgHeartRate }),
    ...(input.energyKcal === undefined ? {} : { energyKcal: input.energyKcal }),
    ...(input.externalId === undefined ? {} : { externalId: input.externalId }),
  }));
}

// ---------------------------------------------------------------------------------------------
// One source per session
// ---------------------------------------------------------------------------------------------

export type OneSourceOptions = Readonly<{
  /** Share of the SHORTER activity that must overlap for two to be the same session, in (0, 1]. Default 0.5. */
  minOverlapShare?: number;
  /** Sources from most to least trusted; a source not listed ranks below every listed one. */
  sourcePriority: readonly ActivitySource[];
}>;

export type DuplicateActivity = Readonly<{ activity: Activity; replacedBy: Activity }>;

export type SessionMerge = Readonly<{
  kept: readonly Activity[];
  duplicates: readonly DuplicateActivity[];
}>;

const DEFAULT_OVERLAP_SHARE = 0.5;

function sportKey(sport: string): string {
  return sport.trim().toLowerCase();
}

function sameSession(a: Activity, b: Activity, share: number): boolean {
  if (a.startMinute === undefined || b.startMinute === undefined) return false;
  if (a.day !== b.day || sportKey(a.sport) !== sportKey(b.sport)) return false;
  const aStart = a.startMinute * 60;
  const bStart = b.startMinute * 60;
  const aEnd = aStart + a.durationSeconds;
  const bEnd = bStart + b.durationSeconds;
  const overlap = (aEnd < bEnd ? aEnd : bEnd) - (aStart > bStart ? aStart : bStart);
  if (!(overlap > 0)) return false;
  const shortest = a.durationSeconds < b.durationSeconds ? a.durationSeconds : b.durationSeconds;
  return overlap >= share * shortest;
}

/**
 * Collapses recordings of the same session into one. Two activities are the same session when they have the same sport
 * and day, BOTH have a start time, and overlap by at least `minOverlapShare` of the shorter. The winner is the one
 * from the most trusted source, ties going to the first in input order. Nothing is lost: `kept` and `duplicates`
 * together are exactly the input, each in input order. Without a start time two activities stay distinct.
 */
export function oneSourcePerSession(activities: readonly Activity[], options: OneSourceOptions): Result<SessionMerge, ActivityError> {
  const share = options.minOverlapShare ?? DEFAULT_OVERLAP_SHARE;
  if (!finite(share) || !(share > 0) || share > 1) return err("invalid-overlap-share");
  if (!Array.isArray(options.sourcePriority)) return err("invalid-priority");
  const rank = (a: Activity): number => {
    const i = options.sourcePriority.indexOf(a.source);
    return i === -1 ? options.sourcePriority.length : i;
  };
  // Stable order of consideration: best source first, then input order.
  const order = activities.map((activity, index) => ({ activity, index }));
  order.sort((x, y) => rank(x.activity) - rank(y.activity) || x.index - y.index);
  const winners: { activity: Activity; index: number }[] = [];
  const replaced = new Map<number, Activity>();
  for (const candidate of order) {
    const winner = winners.find((w) => sameSession(w.activity, candidate.activity, share));
    if (winner === undefined) winners.push(candidate);
    else replaced.set(candidate.index, winner.activity);
  }
  const kept: Activity[] = [];
  const duplicates: DuplicateActivity[] = [];
  activities.forEach((activity, index) => {
    const by = replaced.get(index);
    if (by === undefined) kept.push(activity);
    else duplicates.push(Object.freeze({ activity, replacedBy: by }));
  });
  return ok(Object.freeze({ kept: Object.freeze(kept), duplicates: Object.freeze(duplicates) }));
}

// ---------------------------------------------------------------------------------------------
// Weekly volume
// ---------------------------------------------------------------------------------------------

export type SportVolume = Readonly<{
  sport: string;
  sessions: number;
  seconds: number;
  /** Sum over the sessions that have a distance; `sessionsWithDistance` says how many that is. */
  meters: number;
  sessionsWithDistance: number;
}>;

export type WeekVolume = Readonly<{ monday: IsoDate; sports: readonly SportVolume[] }>;


function volumeOf(activities: readonly Activity[], monday: IsoDate, sport: string | undefined): readonly SportVolume[] {
  const end = addDays(monday, 6);
  const wanted = sport === undefined ? undefined : sportKey(sport);
  const bySport = new Map<string, { sport: string; sessions: number; seconds: number; meters: number; withDistance: number }>();
  for (const a of activities) {
    if (a.day < monday || a.day > end) continue;
    const key = sportKey(a.sport);
    if (wanted !== undefined && key !== wanted) continue;
    const row = bySport.get(key) ?? { sport: a.sport.trim(), sessions: 0, seconds: 0, meters: 0, withDistance: 0 };
    row.sessions += 1;
    row.seconds += a.durationSeconds;
    if (a.distanceMeters !== undefined) {
      row.meters += a.distanceMeters;
      row.withDistance += 1;
    }
    bySport.set(key, row);
  }
  return Object.freeze(
    [...bySport.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, r]) => Object.freeze({ sport: r.sport, sessions: r.sessions, seconds: r.seconds, meters: r.meters, sessionsWithDistance: r.withDistance })),
  );
}

function checkMonday(monday: IsoDate): ActivityError | null {
  if (!isIsoDate(monday)) return "invalid-day";
  return isMonday(monday) ? null : "not-monday";
}

/** Sessions, seconds and metres per sport for the week starting `mondayDay` (Monday to Sunday), sports sorted by name. */
export function weeklyVolume(activities: readonly Activity[], mondayDay: IsoDate, sport?: string): Result<readonly SportVolume[], ActivityError> {
  const bad = checkMonday(mondayDay);
  if (bad !== null) return err(bad);
  return ok(volumeOf(activities, mondayDay, sport));
}

/** Longest range of weeks walked (about twenty years): a hostile range cannot hang the app. */
const MAX_WEEKS = 1040;

function mondaysBetween(from: IsoDate, to: IsoDate): Result<readonly IsoDate[], ActivityError> {
  const bad = checkMonday(from) ?? checkMonday(to);
  if (bad !== null) return err(bad);
  const span = daysBetween(from, to);
  if (span < 0) return err("invalid-range");
  if (span / 7 + 1 > MAX_WEEKS) return err("range-too-long");
  const out: IsoDate[] = [];
  for (let d = 0; d <= span; d += 7) out.push(addDays(from, d));
  return ok(out);
}

/** One entry per week from the Monday `from` to the Monday `to`, both included; empty weeks have no sports. */
export function volumeByWeek(activities: readonly Activity[], from: IsoDate, to: IsoDate): Result<readonly WeekVolume[], ActivityError> {
  const mondays = mondaysBetween(from, to);
  if (!mondays.ok) return mondays;
  return ok(Object.freeze(mondays.value.map((monday) => Object.freeze({ monday, sports: volumeOf(activities, monday, undefined) }))));
}

// ---------------------------------------------------------------------------------------------
// Weekly kilometre goal
// ---------------------------------------------------------------------------------------------

export type KmProgress = Readonly<{
  km: number;
  /** km / goal clamped to 0..1. */
  fraction: number;
  /** Kilometres still to go, never negative. */
  remainingKm: number;
}>;

function weekKm(activities: readonly Activity[], monday: IsoDate, sport: string | undefined): number {
  let meters = 0;
  for (const row of volumeOf(activities, monday, sport)) meters += row.meters;
  return meters / 1000;
}

function progressOf(km: number, goalKm: number): KmProgress {
  const raw = km / goalKm;
  const fraction = raw < 0 ? 0 : raw > 1 ? 1 : raw;
  return Object.freeze({ km, fraction, remainingKm: km >= goalKm ? 0 : goalKm - km });
}

/** Kilometres of the week against the goal. `sport` restricts the count (e.g. only running); omitted counts every sport with a distance. */
export function weeklyKmProgress(activities: readonly Activity[], monday: IsoDate, goalKm: number, sport?: string): Result<KmProgress, ActivityError> {
  const bad = checkMonday(monday);
  if (bad !== null) return err(bad);
  if (!finite(goalKm) || !(goalKm > 0)) return err("invalid-goal");
  return ok(progressOf(weekKm(activities, monday, sport), goalKm));
}

/** A weekly goal in force from `from` until a later entry replaces it: the history of the goal. */
export type KmGoalChange = Readonly<{ from: IsoDate; goalKm: number }>;

export type KmHistoryWeek = Readonly<{
  monday: IsoDate;
  km: number;
  /** The goal in force that week; `null` when none had started yet. */
  goalKm: number | null;
  fraction: number | null;
  remainingKm: number | null;
}>;

/** Each week from the Monday `from` to the Monday `to` with the goal that was in force THEN, so changing the goal never rewrites the past. */
export function weeklyKmHistory(
  activities: readonly Activity[],
  goals: readonly KmGoalChange[],
  from: IsoDate,
  to: IsoDate,
  sport?: string,
): Result<readonly KmHistoryWeek[], ActivityError> {
  const mondays = mondaysBetween(from, to);
  if (!mondays.ok) return mondays;
  for (const g of goals) {
    if (!isIsoDate(g.from)) return err("invalid-day");
    if (!finite(g.goalKm) || !(g.goalKm > 0)) return err("invalid-goal");
  }
  const sorted = [...goals].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const weeks = mondays.value.map((monday): KmHistoryWeek => {
    let goalKm: number | null = null;
    for (const g of sorted) if (g.from <= monday) goalKm = g.goalKm;
    const km = weekKm(activities, monday, sport);
    if (goalKm === null) return Object.freeze({ monday, km, goalKm: null, fraction: null, remainingKm: null });
    const p = progressOf(km, goalKm);
    return Object.freeze({ monday, km, goalKm, fraction: p.fraction, remainingKm: p.remainingKm });
  });
  return ok(Object.freeze(weeks));
}
