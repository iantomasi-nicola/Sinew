import type { Json } from "@sinew/data";
import { backupWith } from "./backup-file";
import { dayAt, nowMs, weekdayIndex } from "./clock";

/*
  A synthetic training week, written as plain JSON on purpose: it does not call the domain, so what the tests expect is worked out by hand.
  Every id, title and number is invented. The days are relative to this week's Monday, so the test never depends on the date it runs.

    planned  Monday 10:00 «Lungo di prova» running, script 10m Z1 + 3 x (3m Z4 + 2m Z1) + 5m Z1 = 1800 s
             Wednesday «Forza di prova» strength, 3x8 Pull-up rest 90s (the time of a rep is unknown: no duration)
    done     Monday 10:00 manual 3600 s 10 km running; the same session from intervals.icu (10:05, 3000 s) is hidden; a session of the live workout
             of 1800 s (squat 8 x 60 kg done, 2 sets not done)
             -> this week: 2 sessions, 1 h 30, 10 km
    records  400 m in 1:15, 800 m in 2:45, 5 km in 20:00 -> critical pace 4:05 /km;  Trazioni 12 reps
*/

export const SCRIPT = "10m Z1\n3x (3m Z4, 2m Z1)\n5m Z1\n";

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export const ids = { lungo: uuid(1), forza: uuid(2), session: uuid(10), manual: uuid(11), icu: uuid(12), calis: uuid(13), old: uuid(14) } as const;

/** Days from today back to this week's Monday. */
const sinceMonday = (): number => -weekdayIndex();

/** The calendar day `index` days after this week's Monday (0 = Monday). */
export const weekDay = (index: number): string => dayAt(sinceMonday() + index);

let sequence = 0;
function record(collection: string, id: string, data: Json): Json {
  sequence += 1;
  const wall = nowMs() - 120_000 + sequence;
  return { collection, id, data, hlc: `${String(wall).padStart(15, "0")}:000000:e2e`, deleted: false };
}

const best = (n: number, subject: string, seconds: number): Json =>
  record("personal_records", uuid(n), { id: uuid(n), kind: "best-time", subject, value: seconds, unit: "s", day: weekDay(0) });

export function trainingBackup(options: { readonly withRecords?: boolean; readonly withIntervals?: boolean } = {}): Buffer {
  sequence = 0;
  const monday = new Date(`${weekDay(0)}T12:00:00`).getTime();
  const records: Json[] = [
    record("planned_workouts", ids.lungo, { id: ids.lungo, day: weekDay(0), startTime: "10:00", title: "Lungo di prova", sport: "running", script: SCRIPT, durationSeconds: 1800, source: "local", sync: "local-only" }),
    record("planned_workouts", ids.forza, { id: ids.forza, day: weekDay(2), title: "Forza di prova", sport: "strength", script: "3x8 Pull-up rest 90s\n", source: "local", sync: "local-only" }),
    record("activities", ids.manual, { id: ids.manual, source: "manual", sport: "running", day: weekDay(0), startMinute: 600, durationSeconds: 3600, distanceMeters: 10000 }),
    record("activities", ids.old, { id: ids.old, source: "manual", sport: "running", day: weekDay(-14), startMinute: 600, durationSeconds: 2400, distanceMeters: 7500 }),
    record("activities", ids.icu, { id: ids.icu, source: "intervals", sport: "running", day: weekDay(0), startMinute: 605, durationSeconds: 3000 }),
    record("workout_sessions", ids.session, {
      id: ids.session,
      title: "Squat di prova",
      startedAtMs: monday,
      finishedAtMs: monday + 1_800_000,
      activeSeconds: 1800,
      totalSeconds: 1800,
      pausedSeconds: 0,
      restSeconds: 0,
      pauses: [],
      closeReason: "completed",
      sets: [
        { phase: { index: 0, kind: "set", label: "Squat", reps: 8, load: { kg: 60 }, setNumber: 1, setCount: 3 }, outcome: "done", result: { reps: 8, loadKg: 60 }, source: "user" },
        { phase: { index: 1, kind: "set", label: "Squat", reps: 8, load: { kg: 60 }, setNumber: 2, setCount: 3 }, outcome: "not-done" },
        { phase: { index: 2, kind: "set", label: "Squat", reps: 8, load: { kg: 60 }, setNumber: 3, setCount: 3 }, outcome: "not-done" },
      ],
      counts: { done: 1, skipped: 0, partial: 0, notDone: 2 },
    }),
  ];
  if (options.withIntervals ?? false) {
    // The workout of the design review: planned on intervals.icu (read only here), a short strength session.
    records.push(record("planned_workouts", ids.calis, { id: ids.calis, day: weekDay(3), title: "CALIS", sport: "strength", script: "", durationSeconds: 300, source: "intervals", sync: "in-sync", externalId: "icu-4242" }));
  }
  if (options.withRecords ?? true) {
    records.push(best(20, "400 m", 75), best(21, "800 m", 165), best(22, "5 km", 1200));
    records.push(record("personal_records", uuid(23), { id: uuid(23), kind: "max-reps", subject: "Trazioni", value: 12, unit: "reps", day: weekDay(0) }));
  }
  return backupWith([], records);
}
