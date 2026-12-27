import { ACTIVITY_COLLECTION_SCHEMAS } from "./activity-records";
import { PRICE_COLLECTION_SCHEMAS } from "./price-records";
import { TEMPLATE_COLLECTION_SCHEMAS } from "./template-records";
import { RECURRING_COLLECTION_SCHEMAS } from "./recurring-records";
import { MEASURE_COLLECTION_SCHEMAS } from "./measure-records";
import { RECORD_COLLECTION_SCHEMAS } from "./record-records";
import { WELLNESS_COLLECTION_SCHEMAS } from "./wellness-records";
import { PROFILE_COLLECTION_SCHEMAS } from "./profile-records";
import { NUTRITION_TARGETS_COLLECTION_SCHEMAS } from "./nutrition-targets-records";
import { FILL_PREFERENCES_COLLECTION_SCHEMAS } from "./fill-preferences-records";
import { FOOD_MARKS_COLLECTION_SCHEMAS } from "./food-marks-records";
import { SCRIPT_REFERENCES_COLLECTION_SCHEMAS } from "./script-references-records";
import { PROGRESS_PHOTO_COLLECTION_SCHEMAS } from "./progress-photo-records";
import { SUPPLEMENT_COLLECTION_SCHEMAS } from "./supplement-records";
import { LIFESTYLE_COLLECTION_SCHEMAS } from "./lifestyle-records";
import { CUSTOM_EXERCISE_COLLECTION_SCHEMAS } from "./custom-exercise-records";
import { GEAR_COLLECTION_SCHEMAS } from "./gear-records";
import { EFFORT_COLLECTION_SCHEMAS } from "./effort-records";
import { HEALTH_COLLECTION_SCHEMAS } from "./health-records";
import { RUN_TEST_COLLECTION_SCHEMAS } from "./run-test-records";
import { SCALE_COLLECTION_SCHEMAS } from "./scale-records";
import { SPENDING_SETTINGS_COLLECTION_SCHEMAS } from "./spending-settings-records";
import { FOOD_MICROS_COLLECTION_SCHEMAS } from "./food-micros-records";
import { DOMAIN_COLLECTION_SCHEMAS } from "./domain-records";
import { TRAINING_COLLECTION_SCHEMAS } from "./training-records";
import { WORKOUT_SESSION_COLLECTION_SCHEMAS } from "./workout-session-records";
import { ASSISTANT_COLLECTION_SCHEMAS } from "./assistant-records";
import { OFF_COLLECTION_SCHEMAS } from "./off-records";
import { HISTORY_COLLECTION_SCHEMAS } from "./history";
import { LEGACY_UNDO_COLLECTION_SCHEMAS } from "./legacy-undo";
import type { CollectionSchemas } from "./record";

/** Every collection that has a domain bridge. The two sets never share a name. */
export const ALL_DOMAIN_COLLECTION_SCHEMAS: CollectionSchemas = {
  ...DOMAIN_COLLECTION_SCHEMAS,
  ...TRAINING_COLLECTION_SCHEMAS,
  ...WORKOUT_SESSION_COLLECTION_SCHEMAS,
  ...ACTIVITY_COLLECTION_SCHEMAS,
  ...PRICE_COLLECTION_SCHEMAS,
  ...TEMPLATE_COLLECTION_SCHEMAS,
  ...RECURRING_COLLECTION_SCHEMAS,
  ...MEASURE_COLLECTION_SCHEMAS,
  ...RECORD_COLLECTION_SCHEMAS,
  ...WELLNESS_COLLECTION_SCHEMAS,
  ...PROFILE_COLLECTION_SCHEMAS,
  ...NUTRITION_TARGETS_COLLECTION_SCHEMAS,
  ...FILL_PREFERENCES_COLLECTION_SCHEMAS,
  ...FOOD_MARKS_COLLECTION_SCHEMAS,
  ...SCRIPT_REFERENCES_COLLECTION_SCHEMAS,
  ...PROGRESS_PHOTO_COLLECTION_SCHEMAS,
  ...SUPPLEMENT_COLLECTION_SCHEMAS,
  ...LIFESTYLE_COLLECTION_SCHEMAS,
  ...CUSTOM_EXERCISE_COLLECTION_SCHEMAS,
  ...GEAR_COLLECTION_SCHEMAS,
  ...EFFORT_COLLECTION_SCHEMAS,
  ...HEALTH_COLLECTION_SCHEMAS,
  ...RUN_TEST_COLLECTION_SCHEMAS,
  ...SCALE_COLLECTION_SCHEMAS,
  ...SPENDING_SETTINGS_COLLECTION_SCHEMAS,
  ...FOOD_MICROS_COLLECTION_SCHEMAS,
};

/**
 * Synced plus local schemas: the one map the app validates writes with. Which of them sync is decided by `LOCAL_ONLY_COLLECTIONS`, not here.
 * It has its own entry point (`@sinew/data/app-schemas`) so the app can fetch it on demand (`createLazySchemas`) instead of in the first download.
 */
export const APP_COLLECTION_SCHEMAS: CollectionSchemas = { ...ALL_DOMAIN_COLLECTION_SCHEMAS, ...OFF_COLLECTION_SCHEMAS, ...ASSISTANT_COLLECTION_SCHEMAS, ...HISTORY_COLLECTION_SCHEMAS, ...LEGACY_UNDO_COLLECTION_SCHEMAS };
