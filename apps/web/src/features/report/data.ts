import {
  activityFromData,
  extraPurchaseFromData,
  findNutritionTargets,
  foodFromData,
  healthMeasureFromData,
  mealLogFromData,
  movementFromData,
  NUTRITION_TARGETS_COLLECTION,
  personalRecordFromData,
  progressPhotoFromData,
  plannedWorkoutFromData,
  recipeFromData,
  recordDismissalFromData,
  workoutSessionFromData,
} from "@sinew/data";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection, type CollectionState } from "../../data/useCollection";
import { CHECKIN_SKIPS, readSkips } from "../checkin/skips";
import { readWeighIns, WEIGH_INS } from "../checkin/records";
import { readWellness, WELLNESS } from "../checkin/wellness";
import { readRows } from "../pantry/read";
import type { ReportInput } from "./report";

/** What the report reads, already through the bridges. Rows a bridge refuses are counted, never hidden. */
export type ReportData = Omit<ReportInput, "week" | "today"> & { readonly rejected: number };

export type ReportState =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | { readonly status: "ready"; readonly data: ReportData };

/** Live: read again after every local write and every sync. */
export function useReportData(runtime: AppRuntime): ReportState {
  const meals = useCollection(runtime, "meal_log");
  const foods = useCollection(runtime, "foods");
  const recipes = useCollection(runtime, "recipes");
  const skips = useCollection(runtime, CHECKIN_SKIPS);
  const targets = useCollection(runtime, NUTRITION_TARGETS_COLLECTION);
  const weighIns = useCollection(runtime, WEIGH_INS);
  const wellness = useCollection(runtime, WELLNESS);
  const sessions = useCollection(runtime, "workout_sessions");
  const activities = useCollection(runtime, "activities");
  const planned = useCollection(runtime, "planned_workouts");
  const records = useCollection(runtime, "personal_records");
  const dismissals = useCollection(runtime, "record_dismissals");
  const movements = useCollection(runtime, "stock_movements");
  const extras = useCollection(runtime, "extra_purchases");
  const health = useCollection(runtime, "health_measurements");
  const photos = useCollection(runtime, "progress_photos");
  return useMemo<ReportState>(() => {
    const all: readonly CollectionState[] = [meals, foods, recipes, skips, targets, weighIns, wellness, sessions, activities, planned, records, dismissals, movements, extras, health, photos];
    const failed = all.find((s) => s.status === "failed");
    if (failed !== undefined) return { status: "failed", message: failed.message };
    if (meals.status !== "ready" || foods.status !== "ready" || recipes.status !== "ready" || skips.status !== "ready" || targets.status !== "ready" || weighIns.status !== "ready" || wellness.status !== "ready" || sessions.status !== "ready" || activities.status !== "ready" || planned.status !== "ready" || records.status !== "ready" || dismissals.status !== "ready" || movements.status !== "ready" || extras.status !== "ready" || health.status !== "ready" || photos.status !== "ready") return { status: "loading" };
    const m = readRows("meal_log", meals.records, mealLogFromData);
    const f = readRows("foods", foods.records, foodFromData);
    const r = readRows("recipes", recipes.records, recipeFromData);
    const k = readSkips(skips.records);
    const w = readWeighIns(weighIns.records);
    const wl = readWellness(wellness.records);
    const s = readRows("workout_sessions", sessions.records, workoutSessionFromData);
    const a = readRows("activities", activities.records, activityFromData);
    const p = readRows("planned_workouts", planned.records, plannedWorkoutFromData);
    const pr = readRows("personal_records", records.records, personalRecordFromData);
    const d = readRows("record_dismissals", dismissals.records, recordDismissalFromData);
    const mv = readRows("stock_movements", movements.records, movementFromData);
    const ex = readRows("extra_purchases", extras.records, extraPurchaseFromData);
    const hm = readRows("health_measurements", health.records, healthMeasureFromData);
    const ph = readRows("progress_photos", photos.records, progressPhotoFromData);
    const lookup = findNutritionTargets(targets.records);
    return {
      status: "ready",
      data: {
        meals: m.items,
        foods: new Map(f.items.map((food) => [food.id, food])),
        recipes: new Map(r.items.map((recipe) => [recipe.id, recipe])),
        skippedDays: new Set(k.skips.keys()),
        limits: lookup.status === "ok" ? lookup.targets : null,
        weighIns: w.rows.map((row) => row.weighIn),
        wellness: [...wl.byDay.values()],
        sessions: s.items,
        activities: a.items,
        planned: p.items,
        records: pr.items,
        dismissed: d.items,
        movements: mv.items,
        extraPurchases: ex.items,
        health: hm.items,
        photoDays: ph.items.map((photo) => photo.day),
        rejected: m.unreadable.length + f.unreadable.length + r.unreadable.length + k.rejected + w.rejected + wl.rejected + s.unreadable.length + a.unreadable.length + p.unreadable.length + pr.unreadable.length + d.unreadable.length + mv.unreadable.length + ex.unreadable.length + hm.unreadable.length + ph.unreadable.length,
      },
    };
  }, [meals, foods, recipes, skips, targets, weighIns, wellness, sessions, activities, planned, records, dismissals, movements, extras, health, photos]);
}
