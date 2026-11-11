import { activityFromData, plannedWorkoutFromData, raceGoalFromData, workoutSessionFromData } from "@sinew/data";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection, type CollectionState } from "../../data/useCollection";
import { CHECKIN_SKIPS, readSkips } from "../checkin/skips";
import { useMealPlan } from "../mealplan/useMealPlan";
import { readRows, type Unreadable } from "../pantry/read";
import { buildLog } from "../training/log";
import type { CalendarInput } from "./calendar";

export type CalendarState =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly input: CalendarInput; readonly unreadable: readonly Unreadable[] };

/**
 * Everything the calendar marks, read live through the bridges the other screens use: nothing is copied or stored here. A row a bridge
 * refuses is set aside and reported, never a blank page. The meals come from the meal plan's own reader.
 */
export function useCalendarData(runtime: AppRuntime): CalendarState {
  const meals = useMealPlan(runtime);
  const workouts = useCollection(runtime, "planned_workouts");
  const activities = useCollection(runtime, "activities");
  const sessions = useCollection(runtime, "workout_sessions");
  const races = useCollection(runtime, "race_goals");
  const skips = useCollection(runtime, CHECKIN_SKIPS);

  return useMemo<CalendarState>(() => {
    const all: readonly CollectionState[] = [workouts, activities, sessions, races, skips];
    for (const state of all) if (state.status === "failed") return { status: "failed", message: state.message };
    if (meals.status === "failed") return { status: "failed", message: meals.message };
    if (meals.status !== "ready" || workouts.status !== "ready" || activities.status !== "ready" || sessions.status !== "ready" || races.status !== "ready" || skips.status !== "ready") return { status: "loading" };
    const w = readRows("planned_workouts", workouts.records, plannedWorkoutFromData);
    const a = readRows("activities", activities.records, activityFromData);
    const s = readRows("workout_sessions", sessions.records, workoutSessionFromData);
    const r = readRows("race_goals", races.records, raceGoalFromData);
    const k = readSkips(skips.records);
    return {
      status: "ready",
      input: {
        plan: meals.data.plan,
        log: meals.data.log,
        workouts: w.items,
        done: buildLog(s.items, a.items).entries,
        races: r.items,
        skipped: new Set(k.skips.keys()),
      },
      unreadable: [...meals.unreadable, ...w.unreadable, ...a.unreadable, ...s.unreadable, ...r.unreadable],
    };
  }, [meals, workouts, activities, sessions, races, skips]);
}
