import {
  activityFromData,
  customExerciseFromData,
  goalFromData,
  personalRecordFromData,
  plannedWorkoutFromData,
  recordDismissalFromData,
  workoutSessionFromData,
} from "@sinew/data";
import { exerciseSets, type Activity, type CustomExercise, type ExerciseSet, type Goal, type PersonalRecord, type PlannedWorkout, type RecordDismissal, type WorkoutSession } from "@sinew/domain";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection, type CollectionState } from "../../data/useCollection";
import { readRows, type Unreadable } from "../pantry/read";

export type Loaded<T> =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | ({ readonly status: "ready"; readonly unreadable: readonly Unreadable[] } & T);

function failure(states: readonly CollectionState[]): string | null {
  for (const state of states) if (state.status === "failed") return state.message;
  return null;
}

export type PlannedState = Loaded<{ readonly plan: readonly PlannedWorkout[] }>;

/** The training plan, live: read again after every local write and every sync. Rows a bridge refuses are set aside and reported. */
export function usePlanned(runtime: AppRuntime): PlannedState {
  const planned = useCollection(runtime, "planned_workouts");
  return useMemo<PlannedState>(() => {
    if (planned.status === "failed") return { status: "failed", message: planned.message };
    if (planned.status !== "ready") return { status: "loading" };
    const rows = readRows("planned_workouts", planned.records, plannedWorkoutFromData);
    return { status: "ready", plan: rows.items, unreadable: rows.unreadable };
  }, [planned]);
}

export type LogState = Loaded<{
  readonly sessions: readonly WorkoutSession[];
  readonly activities: readonly Activity[];
  readonly records: readonly PersonalRecord[];
  readonly dismissed: readonly RecordDismissal[];
}>;

/** What was done: the finished live sessions and the activities of every source, with the records (to find the ones a session beat). */
export function useLog(runtime: AppRuntime): LogState {
  const sessions = useCollection(runtime, "workout_sessions");
  const activities = useCollection(runtime, "activities");
  const records = useCollection(runtime, "personal_records");
  const dismissals = useCollection(runtime, "record_dismissals");
  return useMemo<LogState>(() => {
    const failed = failure([sessions, activities, records, dismissals]);
    if (failed !== null) return { status: "failed", message: failed };
    if (sessions.status !== "ready" || activities.status !== "ready" || records.status !== "ready" || dismissals.status !== "ready") return { status: "loading" };
    const s = readRows("workout_sessions", sessions.records, workoutSessionFromData);
    const a = readRows("activities", activities.records, activityFromData);
    const r = readRows("personal_records", records.records, personalRecordFromData);
    const d = readRows("record_dismissals", dismissals.records, recordDismissalFromData);
    return { status: "ready", sessions: s.items, activities: a.items, records: r.items, dismissed: d.items, unreadable: [...s.unreadable, ...a.unreadable, ...r.unreadable, ...d.unreadable] };
  }, [sessions, activities, records, dismissals]);
}

export type RecordsState = Loaded<{ readonly records: readonly PersonalRecord[]; readonly goals: readonly Goal[] }>;

/** The personal records and the goals. */
export function useRecords(runtime: AppRuntime): RecordsState {
  const records = useCollection(runtime, "personal_records");
  const goals = useCollection(runtime, "goals");
  return useMemo<RecordsState>(() => {
    const failed = failure([records, goals]);
    if (failed !== null) return { status: "failed", message: failed };
    if (records.status !== "ready" || goals.status !== "ready") return { status: "loading" };
    const r = readRows("personal_records", records.records, personalRecordFromData);
    const g = readRows("goals", goals.records, goalFromData);
    return { status: "ready", records: r.items, goals: g.items, unreadable: [...r.unreadable, ...g.unreadable] };
  }, [records, goals]);
}

export type CustomExercisesState = Loaded<{ readonly items: readonly CustomExercise[] }>;

/** The exercises the person added to the library, live. Rows the bridge refuses are set aside and reported. */
export function useCustomExercises(runtime: AppRuntime): CustomExercisesState {
  const state = useCollection(runtime, "custom_exercises");
  return useMemo<CustomExercisesState>(() => {
    if (state.status === "failed") return { status: "failed", message: state.message };
    if (state.status !== "ready") return { status: "loading" };
    const rows = readRows("custom_exercises", state.records, customExerciseFromData);
    return { status: "ready", items: rows.items, unreadable: rows.unreadable };
  }, [state]);
}

export type ExerciseSetsState = Loaded<{ readonly sets: readonly ExerciseSet[] }>;

/** Every done set of every exercise, live, from the finished live sessions (the history the progression reads). */
export function useExerciseSets(runtime: AppRuntime): ExerciseSetsState {
  const sessions = useCollection(runtime, "workout_sessions");
  return useMemo<ExerciseSetsState>(() => {
    if (sessions.status === "failed") return { status: "failed", message: sessions.message };
    if (sessions.status !== "ready") return { status: "loading" };
    const rows = readRows("workout_sessions", sessions.records, workoutSessionFromData);
    return { status: "ready", sets: exerciseSets(rows.items), unreadable: rows.unreadable };
  }, [sessions]);
}
