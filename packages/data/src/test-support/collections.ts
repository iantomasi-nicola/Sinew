/**
 * Every collection that has a bridge, sorted. The three inventory tests (training-records, off-records, v05-flow) read this one list,
 * so adding a collection means editing ONE place, on purpose: a new collection must be added here by the person who adds its bridge.
 */
export const ALL_COLLECTION_NAMES: readonly string[] = [
  "activities", "body_composition_references", "body_composition_settings", "body_measurements", "custom_exercises", "daily_steps", "daily_wellness", "extra_purchases", "fill_preferences", "food_marks", "food_micros",
  "food_prices", "foods", "gear_items", "gear_uses", "goals", "health_measurements", "journal_entries", "meal_log", "meal_times", "nutrition_targets", "personal_records",
  "plan_items", "planned_consumption", "planned_workouts", "profile", "progress_photos", "recipes", "record_dismissals", "recurring_meals", "removed_activities", "run_tests", "scale_measurements", "script_references", "session_efforts", "shopping_extras", "soreness_days", "spending_settings", "stock_movements", "supplement_intakes", "supplements", "week_templates",
  "weigh_ins", "workout_sessions",
];
