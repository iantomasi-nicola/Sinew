import type { Activity } from "./activities";
import { daysBetween } from "./calendar";

/**
 * Sessions comparable with a chosen one, by criteria shown on screen. Pure selection and arithmetic over what was recorded:
 * no estimate, no score. Same sport (exact match of the recorded name); then the size must be within `tolerance` of the chosen one:
 * by distance when the chosen session has a distance, otherwise by duration. A session without that measure is left out (never read as 0).
 */
export const SIMILAR_TOLERANCE = 0.1;
export const SIMILAR_MAX = 12;

export type SimilarBasis = "distance" | "duration";

export type SimilarSession = Readonly<{
  id: string;
  day: string;
  durationSeconds: number;
  distanceMeters: number | undefined;
  /** Distance over duration of the recorded session, when it has a distance; otherwise undefined. */
  metersPerSecond: number | undefined;
  avgHeartRate: number | undefined;
  elevationGainMeters: number | undefined;
  isChosen: boolean;
}>;

export type SimilarResult = Readonly<{
  basis: SimilarBasis;
  tolerance: number;
  /** Oldest first; the chosen session is among them. Capped to the `SIMILAR_MAX` closest in time to the chosen one. */
  sessions: readonly SimilarSession[];
  /** True when more matched than are shown. */
  truncated: boolean;
}>;

const sameSport = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

function row(a: Activity, chosenId: string): SimilarSession {
  const speed = a.distanceMeters !== undefined && a.distanceMeters > 0 && a.durationSeconds > 0 ? a.distanceMeters / a.durationSeconds : undefined;
  return {
    id: a.id,
    day: a.day,
    durationSeconds: a.durationSeconds,
    distanceMeters: a.distanceMeters,
    metersPerSecond: speed,
    avgHeartRate: a.avgHeartRate,
    elevationGainMeters: a.elevationGainMeters,
    isChosen: a.id === chosenId,
  };
}

export function similarSessions(chosen: Activity, all: readonly Activity[], tolerance: number = SIMILAR_TOLERANCE, max: number = SIMILAR_MAX): SimilarResult {
  const basis: SimilarBasis = chosen.distanceMeters !== undefined && chosen.distanceMeters > 0 ? "distance" : "duration";
  const size = (a: Activity): number | undefined => (basis === "distance" ? a.distanceMeters : a.durationSeconds);
  const reference = size(chosen) ?? 0;
  const matches = all.filter((a) => {
    if (a.id === chosen.id) return true;
    if (!sameSport(a.sport, chosen.sport)) return false;
    const s = size(a);
    return s !== undefined && s > 0 && (s >= reference ? s - reference : reference - s) <= reference * tolerance;
  });
  const distanceInDays = (a: Activity): number => {
    const d = daysBetween(chosen.day, a.day);
    return d < 0 ? -d : d;
  };
  const nearest = [...matches].sort((x, y) => distanceInDays(x) - distanceInDays(y) || x.id.localeCompare(y.id)).slice(0, max);
  const sessions = nearest
    .sort((x, y) => x.day.localeCompare(y.day) || (x.startMinute ?? 0) - (y.startMinute ?? 0) || x.id.localeCompare(y.id))
    .map((a) => row(a, chosen.id));
  return { basis, tolerance, sessions, truncated: matches.length > nearest.length };
}

export type DailyPoint = Readonly<{
  day: string;
  /** Total distance over total time of the day's sessions that have a distance; undefined when none has. */
  metersPerSecond: number | undefined;
  /** Mean heart rate weighted by the time of the sessions that have one; undefined when none has. */
  avgHeartRate: number | undefined;
  sessions: number;
}>;

/** One point per day for a chart: two sessions of the same day are combined, not one hiding the other. Oldest day first; a missing measure is never read as 0. */
export function dailyPoints(sessions: readonly SimilarSession[]): readonly DailyPoint[] {
  const days = new Map<string, SimilarSession[]>();
  for (const s of sessions) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  return [...days]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => {
      const withDistance = list.filter((s) => s.distanceMeters !== undefined && s.distanceMeters > 0 && s.durationSeconds > 0);
      const distance = withDistance.reduce((sum, s) => sum + (s.distanceMeters ?? 0), 0);
      const time = withDistance.reduce((sum, s) => sum + s.durationSeconds, 0);
      const withHr = list.filter((s) => s.avgHeartRate !== undefined && s.durationSeconds > 0);
      const hrTime = withHr.reduce((sum, s) => sum + s.durationSeconds, 0);
      return {
        day,
        metersPerSecond: withDistance.length === 0 ? undefined : distance / time,
        avgHeartRate: withHr.length === 0 ? undefined : withHr.reduce((sum, s) => sum + (s.avgHeartRate ?? 0) * s.durationSeconds, 0) / hrTime,
        sessions: list.length,
      };
    });
}
