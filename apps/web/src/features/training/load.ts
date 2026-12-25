import { sessionEffortFromData } from "@sinew/data";
import { oneSourcePerSession, type Activity, type SessionEffort, type WorkoutSession } from "@sinew/domain";
import type { LoadSession } from "@sinew/science";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { todayOf } from "../pantry/kitchen";
import { readRows } from "../pantry/read";
import { minuteOf, SOURCE_PRIORITY } from "./log";
import type { Loaded } from "./useTraining";

/*
  What the load of training (SCI-TR-07) needs from the log: one row per REAL session, with the effort the person declared or `null`.
  The numbers themselves come only from `@sinew/science`.
*/

/** The registry switch, on since 2026-12-25. Off, the loads disappear and the recorded efforts stay. */
export const TRAINING_LOAD_SWITCHES = { "SCI-TR-07": true } as const;

export const EFFORTS = "session_efforts";

/** The time the effort is multiplied by: rests count, the pauses pressed by hand do not. */
export const sessionMinutes = (session: WorkoutSession): number => session.activeSeconds / 60;
export const activityMinutes = (activity: Activity): number => activity.durationSeconds / 60;

/**
 * One row per real session. A person does one thing at a time, so here two recordings that overlap are one session WHATEVER their sport or
 * kind (the guided workout and the watch that recorded it): the most trusted one counts, with its own effort or that of its copy.
 */
export function loadSessions(sessions: readonly WorkoutSession[], activities: readonly Activity[], efforts: readonly SessionEffort[]): readonly LoadSession[] {
  const rpeOf = new Map(efforts.map((e) => [e.id, e.rpe]));
  const any = "session";
  const recordings: Activity[] = [
    ...activities.map((a) => ({ ...a, sport: any })),
    ...sessions.map((s): Activity => ({ id: s.id, source: "app", sport: any, day: todayOf(s.startedAtMs), startMinute: minuteOf(s.startedAtMs), durationSeconds: s.activeSeconds })),
  ];
  const merged = oneSourcePerSession(recordings, { sourcePriority: SOURCE_PRIORITY });
  if (!merged.ok) return [];
  const copies = new Map<string, number>();
  for (const { activity, replacedBy } of merged.value.duplicates) {
    const rpe = rpeOf.get(activity.id);
    if (rpe !== undefined && !copies.has(replacedBy.id)) copies.set(replacedBy.id, rpe);
  }
  return merged.value.kept.map((a) => ({ day: a.day, minutes: activityMinutes(a), rpe: rpeOf.get(a.id) ?? copies.get(a.id) ?? null }));
}

export type EffortsState = Loaded<{ readonly efforts: readonly SessionEffort[] }>;

/** The declared efforts, live. Rows the bridge refuses are set aside and reported. */
export function useEfforts(runtime: AppRuntime): EffortsState {
  const state = useCollection(runtime, EFFORTS);
  return useMemo<EffortsState>(() => {
    if (state.status === "failed") return { status: "failed", message: state.message };
    if (state.status !== "ready") return { status: "loading" };
    const rows = readRows(EFFORTS, state.records, sessionEffortFromData);
    return { status: "ready", efforts: rows.items, unreadable: rows.unreadable };
  }, [state]);
}
