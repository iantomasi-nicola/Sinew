import { addDays, type IsoDate } from "./calendar";
import type { Activity } from "./activities";
import type { StatsWeeks } from "./exercises";

/**
 * Endurance totals over the last 1, 2, 4, 6 or 12 weeks (SNW-063/134): sessions, time, distance and pace per sport, from the
 * activities that were recorded. Pure arithmetic, no estimate. A missing distance stays missing: distance and pace are `null`
 * when no session of the group has one (never 0), and they only count the sessions that do have one (`sessionsWithDistance` says
 * how many). The pace is the TOTAL time of the sessions with a distance over their TOTAL distance (a weighted mean, not the mean
 * of the paces), so a long run weighs more than a short one. The caller passes activities already reduced to one source per
 * session (`oneSourcePerSession`), so one real session counts once.
 */

export type EnduranceTotal = Readonly<{
  sessions: number;
  seconds: number;
  /** Σ distance of the sessions that have one; `null` when none has (not 0). */
  meters: number | null;
  sessionsWithDistance: number;
  /** Total seconds ÷ total km of the sessions that have a distance; `null` when there is none. Derived, not measured. */
  paceSecondsPerKm: number | null;
}>;

export type EnduranceSport = EnduranceTotal & Readonly<{ sport: string }>;

export type EnduranceStats = Readonly<{
  total: EnduranceTotal;
  /** Most time first, then name. */
  sports: readonly EnduranceSport[];
}>;

const STRENGTH = new Set(["strength", "calisthenics", "weights", "weight training"]);
const key = (sport: string): string => sport.trim().toLowerCase();

/** Whether an activity belongs to the endurance totals (everything that is not a strength or calisthenics session, which have their own). */
export const isEnduranceSport = (sport: string): boolean => !STRENGTH.has(key(sport));

function totalOf(items: readonly Activity[]): EnduranceTotal {
  let seconds = 0;
  let meters = 0;
  let withDistance = 0;
  let secondsWithDistance = 0;
  for (const a of items) {
    seconds += a.durationSeconds;
    if (a.distanceMeters !== undefined && a.distanceMeters > 0) {
      meters += a.distanceMeters;
      withDistance += 1;
      secondsWithDistance += a.durationSeconds;
    }
  }
  return {
    sessions: items.length,
    seconds,
    meters: withDistance === 0 ? null : meters,
    sessionsWithDistance: withDistance,
    paceSecondsPerKm: withDistance === 0 ? null : secondsWithDistance / (meters / 1000),
  };
}

/** The endurance totals of the `weeks × 7` days that end on `today` (included). */
export function enduranceStats(activities: readonly Activity[], weeks: StatsWeeks, today: IsoDate): EnduranceStats {
  const from = addDays(today, -weeks * 7);
  const inside = activities.filter((a) => a.day > from && a.day <= today && isEnduranceSport(a.sport));
  const groups = new Map<string, { sport: string; items: Activity[] }>();
  for (const a of inside) {
    const g = groups.get(key(a.sport)) ?? { sport: a.sport.trim(), items: [] };
    g.items.push(a);
    groups.set(key(a.sport), g);
  }
  const sports = [...groups.entries()]
    .map(([k, g]): EnduranceSport & { k: string } => ({ k, sport: g.sport, ...totalOf(g.items) }))
    .sort((a, b) => b.seconds - a.seconds || a.k.localeCompare(b.k))
    .map(({ k: _k, ...rest }): EnduranceSport => rest);
  return { total: totalOf(inside), sports };
}
