import { oneSourcePerSession, type Activity, type ActivitySource, type DoneWorkout, type IsoDate, type WorkoutSession } from "@sinew/domain";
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
  /** Activities that stay in the list. */
  readonly kept: readonly Activity[];
  /** One recording per REAL session (guided workout and watch of the same moment merged), for the totals of the week and for the load. */
  readonly real: RealRecordings;
}

export interface RealRecordings {
  readonly kept: readonly Activity[];
  readonly duplicates: readonly { readonly activity: Activity; readonly replacedBy: Activity }[];
}

/**
 * The ONE rule that decides what is a real session, shared by the week and the load: a person does one thing at a time, so two recordings
 * that overlap are one session WHATEVER their sport or kind; the most trusted source counts (`SOURCE_PRIORITY`).
 */
export function realRecordings(sessions: readonly WorkoutSession[], activities: readonly Activity[]): RealRecordings {
  const any = "session";
  const recordings: Activity[] = [
    ...activities.map((a) => ({ ...a, sport: any })),
    ...sessions.map((s): Activity => ({ id: s.id, source: "app", sport: any, day: todayOf(s.startedAtMs), startMinute: minuteOf(s.startedAtMs), durationSeconds: s.activeSeconds })),
  ];
  const merged = oneSourcePerSession(recordings, { sourcePriority: SOURCE_PRIORITY });
  return merged.ok ? merged.value : { kept: recordings, duplicates: [] };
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
  return { entries, hidden, kept, real: realRecordings(sessions, activities) };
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

/** The week starting `monday`: how many real sessions, how long, how far. The seven days are Monday to Sunday, like the plan. */
export function weekSummary(model: LogModel, monday: IsoDate): WeekSummary {
  const start = new Date(`${monday}T00:00:00Z`).getTime();
  const inWeek = (day: IsoDate): boolean => {
    const at = new Date(`${day}T00:00:00Z`).getTime();
    return at >= start && at < start + 7 * 86_400_000;
  };
  let count = 0;
  let seconds = 0;
  let meters = 0;
  let withDistance = 0;
  for (const recording of model.real.kept) {
    if (!inWeek(recording.day)) continue;
    count += 1;
    seconds += recording.durationSeconds;
    // The distance of a copy that the winner replaced is not lost: the first recording of the session that has one gives it.
    const distance = recording.distanceMeters ?? model.real.duplicates.find((d) => d.replacedBy.id === recording.id && d.activity.distanceMeters !== undefined)?.activity.distanceMeters;
    if (distance !== undefined) {
      meters += distance;
      withDistance += 1;
    }
  }
  return { sessions: count, seconds, meters: withDistance > 0 ? meters : null };
}

export interface LogFilter {
  /** `null` = every sport; `"live"` = the guided sessions of Sinew; otherwise the sport of an activity. */
  readonly sport: string | null;
  /** The oldest day shown; `null` = no limit. */
  readonly since: IsoDate | null;
}

/** The sports that exist in the list, to offer only choices that return something. */
export function sportsOf(entries: readonly Entry[]): { readonly activities: readonly string[]; readonly live: boolean } {
  const sports = new Set<string>();
  let live = false;
  for (const e of entries) {
    if (e.kind === "session") live = true;
    else sports.add(e.sport);
  }
  return { activities: [...sports].sort(), live };
}

export function filterEntries(entries: readonly Entry[], filter: LogFilter): readonly Entry[] {
  return entries.filter((e) => {
    if (filter.since !== null && e.day < filter.since) return false;
    if (filter.sport === null) return true;
    return filter.sport === "live" ? e.kind === "session" : e.kind === "activity" && e.sport === filter.sport;
  });
}

const csvCell = (text: string): string => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);

/** The entries as CSV, in the order given. A distance the entry does not have is an empty cell (unknown is not 0). */
export function entriesCsv(entries: readonly Entry[]): string {
  const rows = entries.map((e) =>
    e.kind === "session"
      ? [e.day, "session", e.title ?? "", "app", String(e.seconds), ""]
      : [e.day, "activity", e.sport, e.source, String(e.seconds), e.meters === undefined ? "" : String(e.meters)],
  );
  return [["day", "kind", "sport_or_title", "source", "seconds", "meters"], ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}
