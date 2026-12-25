import { oneSourcePerSession, weeklyVolume, type Activity, type ActivitySource, type DoneWorkout, type IsoDate, type WorkoutSession } from "@sinew/domain";
import { todayOf } from "../pantry/kitchen";

/*
  The training log as ONE list of what was done. A finished live session and an activity of any source are different records, shown side by side;
  the same real session recorded by two sources counts once (`oneSourcePerSession`), and the ones hidden are counted and said, never dropped silently.
  Pure: nothing here writes, and a missing measurement stays missing (never 0).
*/

/** Who is trusted first when two sources recorded the same session: what the person typed, then the watch, then the app, then what came from intervals.icu. */
export const SOURCE_PRIORITY: readonly ActivitySource[] = ["manual", "watch", "app", "intervals"];

export type Entry =
  | {
      readonly kind: "session";
      readonly id: string;
      readonly day: IsoDate;
      /** Minutes from midnight of the start, for ordering within a day. */
      readonly minute: number;
      readonly title: string | undefined;
      readonly seconds: number;
      readonly setsDone: number;
      readonly setsTotal: number;
    }
  | {
      readonly kind: "activity";
      readonly id: string;
      readonly day: IsoDate;
      readonly minute: number;
      readonly sport: string;
      readonly source: ActivitySource;
      readonly seconds: number;
      readonly meters: number | undefined;
    };

export interface LogModel {
  readonly entries: readonly Entry[];
  /** Recordings of a session that another source already covers: hidden from the list, counted here. */
  readonly hidden: number;
  /** Activities that stay in the list, for the weekly totals. */
  readonly kept: readonly Activity[];
}

/** Minutes from midnight, in the person's own time zone. */
export const minuteOf = (ms: number): number => {
  const date = new Date(ms);
  return date.getHours() * 60 + date.getMinutes();
};

export function buildLog(sessions: readonly WorkoutSession[], activities: readonly Activity[]): LogModel {
  const merged = oneSourcePerSession(activities, { sourcePriority: SOURCE_PRIORITY });
  const kept = merged.ok ? merged.value.kept : activities;
  const hidden = merged.ok ? merged.value.duplicates.length : 0;
  const entries: Entry[] = [
    ...sessions.map(
      (s): Entry => ({
        kind: "session",
        id: s.id,
        day: todayOf(s.startedAtMs),
        minute: minuteOf(s.startedAtMs),
        title: s.title,
        seconds: s.totalSeconds,
        setsDone: s.counts.done,
        setsTotal: s.counts.done + s.counts.partial + s.counts.skipped + s.counts.notDone,
      }),
    ),
    ...kept.map((a): Entry => ({ kind: "activity", id: a.id, day: a.day, minute: a.startMinute ?? -1, sport: a.sport, source: a.source, seconds: a.durationSeconds, meters: a.distanceMeters })),
  ];
  entries.sort((a, b) => (a.day === b.day ? b.minute - a.minute || a.id.localeCompare(b.id) : a.day < b.day ? 1 : -1));
  return { entries, hidden, kept };
}

/** What the pairing with the plan needs to know about an entry of the log (`pairWorkouts`), with the entry itself. */
export const doneOf = (entry: Entry): DoneWorkout & { readonly entry: Entry } => ({
  key: `${entry.kind}:${entry.id}`,
  day: entry.day,
  minute: entry.minute,
  ...(entry.kind === "activity" ? { sport: entry.sport } : entry.title === undefined ? {} : { title: entry.title }),
  entry,
});

export interface WeekSummary {
  readonly sessions: number;
  readonly seconds: number;
  /** Metres of the sessions that have a distance; `null` when none has one (not 0). */
  readonly meters: number | null;
}

/** The week starting `monday`: how many sessions, how long, how far. The seven days are Monday to Sunday, like the plan. */
export function weekSummary(model: LogModel, monday: IsoDate): WeekSummary {
  const volume = weeklyVolume(model.kept, monday);
  let count = 0;
  let seconds = 0;
  let meters = 0;
  let withDistance = 0;
  if (volume.ok) {
    for (const row of volume.value) {
      count += row.sessions;
      seconds += row.seconds;
      meters += row.meters;
      withDistance += row.sessionsWithDistance;
    }
  }
  for (const entry of model.entries) {
    if (entry.kind !== "session") continue;
    const start = new Date(`${monday}T00:00:00Z`).getTime();
    const day = new Date(`${entry.day}T00:00:00Z`).getTime();
    if (day >= start && day < start + 7 * 86_400_000) {
      count += 1;
      seconds += entry.seconds;
    }
  }
  return { sessions: count, seconds, meters: withDistance > 0 ? meters : null };
}
