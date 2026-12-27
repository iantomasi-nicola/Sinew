export { BACKUP_FORMAT, BACKUP_VERSION, countCollections, exportBackup, importBackup, inspectBackup, quarantineBackup, restoreBackup, undoRestore } from "./backup";
export type { BackupError, BackupInspection, CollectionCounts, ImportSummary, RestoreSummary, UndoError } from "./backup";
export { checkRecord, commitRecords, ensureSchemas, MAX_FUTURE_STAMP_MS, putRecord, putRecords, removeRecord, seedClock } from "./context";
export type { DataContext, WriteError } from "./context";
export { compareHlc, formatHlc, HlcClock, hlcWall } from "./hlc";
export type { Clock, HlcParts } from "./hlc";
export { CURRENT_SCHEMA, openIndexedDbStore, StoreOpenError, StorageFullError, V1_SCHEMA } from "./idb-store";
export type { ClosedReason, IndexedDbStore, OpenHooks, StoreOpenErrorCode, StoreSchema, UpgradeStep } from "./idb-store";
export { ingestRemote, recoverQuarantined } from "./ingest";
export type { IngestError, IngestSummary, RecoverError } from "./ingest";
export { canonicalJson } from "./json";
export type { Json } from "./json";
export { createMemoryStore } from "./memory-store";
export { MAX_RECORD_DATA_DEPTH, MAX_RECORD_DATA_LENGTH, RecordSchema, validateRecord } from "./record";
export type { CollectionSchemas, RecordKey, StoredRecord } from "./record";
export { exportSecrets, importSecrets, PBKDF2_ITERATIONS, SECRETS_FORMAT, SECRETS_VERSION } from "./secrets";
export type { SecretsExportError, SecretsImportError } from "./secrets";
export { readStorageStatus, requestPersistentStorage, storageManagerPort } from "./storage-status";
export type { StoragePort, StorageStatus } from "./storage-status";
export type {
  ApplyOutcome,
  LocalStore,
  NewRestorePoint,
  QuarantineCode,
  QuarantineEntry,
  QuarantineSource,
  RestorePoint,
  RestorePointReason,
  RestorePointSummary,
  Snapshot,
  WriteOutcome,
} from "./store";
export {
  DOMAIN_COLLECTION_SCHEMAS,
  FoodDataSchema,
  foodFromData,
  foodToData,
  movementFromData,
  movementToData,
  PlanItemDataSchema,
  planItemFromData,
  planItemToData,
  PlannedConsumptionDataSchema,
  plannedFromData,
  plannedToData,
  RecipeDataSchema,
  recipeFromData,
  recipeToData,
  StockMovementDataSchema,
} from "./domain-records";
export {
  GoalDataSchema,
  goalFromData,
  goalToData,
  MAX_SCRIPT_LENGTH,
  MealLogDataSchema,
  mealLogFromData,
  mealLogToData,
  PlannedWorkoutDataSchema,
  plannedWorkoutFromData,
  plannedWorkoutToData,
  TRAINING_COLLECTION_SCHEMAS,
  WeighInDataSchema,
  weighInFromData,
  weighInToData,
} from "./training-records";
export { WORKOUT_SESSION_COLLECTION_SCHEMAS, WorkoutSessionDataSchema, workoutSessionFromData, workoutSessionToData } from "./workout-session-records";
export {
  cacheLookup,
  cachePut,
  cacheRecordId,
  DEFAULT_MAX_CACHE_ENTRIES,
  isTransientOffError,
  looseNumber,
  OFF_CACHE_COLLECTION,
  OFF_COLLECTION_SCHEMAS,
  OFF_TTL_MS,
  offCacheFromData,
  offCacheToData,
  OffCacheDataSchema,
  offHttpError,
  offNetworkError,
  offProductKey,
  offSearchKey,
  oneLine,
  parseOffJson,
  parseOffProduct,
  parseOffSearch,
  RawOffProductSchema,
  readOffProductResponse,
  readOffSearchResponse,
} from "./off-records";
export type { CacheLookup, OffCacheEntry, OffCacheValue, OffError, OffHttpResponse, OffParseOptions, OffSearchResult } from "./off-records";
export { IcuActivitySchema, IcuEventSchema, icuRecordId, icuToRecords, IcuWellnessSchema } from "./icu-records";
export type { IcuPayloadKind, IcuQuarantined, IcuRecords, IcuRecordsInput, IcuRecordsOptions, RecordDraft } from "./icu-records";
export { INTERVALS_NAMESPACE, nameUuid } from "./name-uuid";
export { planLegacyImport } from "./legacy-import";
export type { LegacyDayParity, LegacyFileError, LegacyImportOptions, LegacyImportPlan, LegacyParityCheck } from "./legacy-import";
export { applyLegacyImport, LEGACY_MARKS_COLLECTION, LegacyMarkSchema, quarantineId } from "./legacy-apply";
export { compareEngineToSinew } from "./legacy-compare";
export type { DifferenceCause, EngineComparison, MacroComparison, ValueComparison } from "./legacy-compare";
export { canRetryRow, retryQuarantineRow } from "./legacy-retry";
export type { RetryError, RetryOutcome } from "./legacy-retry";
export { captureLegacyPreImage, clearLegacyPreImage, loadLegacyPreImage, saveLegacyPreImage, sealLegacyPreImage, undoLegacyImport } from "./legacy-undo";
export type { LegacyPreImage, LegacyUndoError, SavedLegacyPreImage, LegacyUndoSummary } from "./legacy-undo";
export { BOTH_COLLECTIONS, classifyQuarantine, differences, downloadTextOf, fillGaps, ignoreQuarantineRow, redactForDownload, resolveConflict } from "./legacy-resolve";
export type { ConflictChoice, FieldDifference, LegacyQuarantineConflict, LegacyQuarantineItem, LegacyQuarantineRow, ResolveError } from "./legacy-resolve";
export type { LegacyApplyError, LegacyApplyOptions, LegacyApplySummary, LegacyConflict } from "./legacy-apply";
export { legacyRecordId } from "./legacy-ids";
export { DEFAULT_TARGET_TOLERANCE_PERCENT, legacyTargetCandidates, MAX_TARGET_TOLERANCE_PERCENT } from "./legacy-settings";
export type { LegacySettingsOffer, LegacyTargetCandidate } from "./legacy-settings";
export { MAX_LEGACY_PHOTO_CHARS } from "./legacy-photos";
export type { LegacyPhotoSource } from "./legacy-photos";
export { LEGACY_TARGET_COLLECTIONS } from "./legacy-plan";
export type { LegacyNote, LegacyQuarantined, LegacyRecord, LegacyTargetCollection, LegacyUnmappedField, LegacyWarning } from "./legacy-plan";
export {
  ACTIVITY_COLLECTION_SCHEMAS,
  expiredRemovals,
  mergeSessions,
  REMOVED_ACTIVITIES_COLLECTION,
  removalChange,
  removedSessionFromData,
  restoreSessions,
  sessionFromData,
  sessionToData,
} from "./session-records";
export type { RemovedSession, RestoreSessionError, SessionChange } from "./session-records";
export {
  ActivityDataSchema,
  activityFromData,
  activityToData,
  DailyStepsDataSchema,
  dailyStepsFromData,
  dailyStepsToData,
} from "./activity-records";
export { aiHttpError, aiNumber, aiRange, findJsonObjects, MAX_ANSWER_CHARS, parseAiCheatMeal, parseAiFoodEstimate, parseAiFoodFill, parseAiPrice, pickAiResult, shouldTryNext } from "./ai-records";
export type { AiAnswerError, AiAttempt, AiError, AiFailure, AiParsed, AiPick, AiPriceOptions, AiProviderError, AiTried } from "./ai-records";
export {
  ExtraPurchaseDataSchema,
  extraPurchaseFromData,
  extraPurchaseToData,
  FoodPriceDataSchema,
  foodPriceFromData,
  foodPriceToData,
  PRICE_COLLECTION_SCHEMAS,
  ShoppingExtraDataSchema,
  shoppingExtraFromData,
  shoppingExtraToData,
} from "./price-records";
export type { ExtraPurchase, FoodPrice } from "./price-records";
export { parseAiPhotoFood } from "./ai-photo";
export { DishAnswerSchema, parseAiDish } from "./ai-dish";
export { RECURRING_COLLECTION_SCHEMAS, RecurringMealDataSchema, recurringMealFromData, recurringMealToData } from "./recurring-records";
export { TEMPLATE_COLLECTION_SCHEMAS, WeekTemplateDataSchema, weekTemplateFromData, weekTemplateToData } from "./template-records";
export { MEASURE_COLLECTION_SCHEMAS, BodyMeasurementDataSchema, bodyMeasurementFromData, bodyMeasurementToData } from "./measure-records";
export { CUSTOM_EXERCISE_COLLECTION_SCHEMAS, CustomExerciseDataSchema, customExerciseFromData, customExerciseToData } from "./custom-exercise-records";
export { EFFORT_COLLECTION_SCHEMAS, SessionEffortDataSchema, sessionEffortFromData, sessionEffortToData } from "./effort-records";
export { GEAR_COLLECTION_SCHEMAS, GearDataSchema, GearUseDataSchema, gearFromData, gearToData, gearUseFromData, gearUseToData } from "./gear-records";
export { HEALTH_COLLECTION_SCHEMAS, HealthMeasureDataSchema, healthMeasureFromData, healthMeasureToData } from "./health-records";
export { RUN_TEST_COLLECTION_SCHEMAS, RunTestDataSchema, runTestFromData, runTestToData } from "./run-test-records";
export { JournalEntryDataSchema, LIFESTYLE_COLLECTION_SCHEMAS, SorenessDayDataSchema, journalEntryFromData, journalEntryToData, sorenessDayFromData, sorenessDayToData, LIFESTYLE_NAMESPACE, sorenessIdFor } from "./lifestyle-records";
export { findMealTimes, MEAL_TIMES_COLLECTION, MEAL_TIMES_ID, mealTimesFromData, mealTimesToData, SUPPLEMENT_COLLECTION_SCHEMAS, SupplementDataSchema, SupplementIntakeDataSchema, supplementFromData, supplementIntakeFromData, supplementIntakeToData, supplementToData } from "./supplement-records";
export type { MealTimesLookup } from "./supplement-records";
export { PROGRESS_PHOTO_COLLECTION_SCHEMAS, ProgressPhotoDataSchema, progressPhotoFromData, progressPhotoToData } from "./progress-photo-records";
export {
  PersonalRecordDataSchema,
  personalRecordFromData,
  personalRecordToData,
  RECORD_COLLECTION_SCHEMAS,
  RecordDismissalDataSchema,
  recordDismissalFromData,
  recordDismissalToData,
} from "./record-records";
export { minutesOf, parseAiRecipe } from "./ai-recipe";
export { ASSISTANT_COLLECTION, ASSISTANT_COLLECTION_SCHEMAS, ASSISTANT_QUESTION_KINDS, ASSISTANT_REFUSALS, ASSISTANT_SCREENS, assistantExchangeFromData, AssistantExchangeSchema, refusedResult } from "./assistant-records";
export { parseAssistantAnswer } from "./assistant-answer";
export type { AssistantAnswer, AssistantProposal } from "./assistant-answer";
export type { AssistantExchange, AssistantQuestionKind, AssistantRefusal, AssistantScreen } from "./assistant-records";
export { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
export { LOCAL_ONLY_COLLECTIONS } from "./local-collections";
export { createLazySchemas, SchemasNotLoadedError, type LazySchemas } from "./lazy-schemas";
export { HISTORY_COLLECTION, HistoryDataSchema, listHistories, MAX_HISTORY_VERSIONS, readHistory, restoreVersion, withHistory } from "./history";
export type { HistoryData, HistoryVersion, RecordHistory, RestoreVersionError } from "./history";
export { COLLECTION_NAME_PATTERN, localOnlySet } from "./store";
export type { BackupOptions } from "./backup";
export { exportFullBackup, FULL_BACKUP_FORMAT, FULL_BACKUP_VERSION, imageRefs, inspectFullBackup, MAX_FULL_BACKUP_IMAGES, previewFullBackup, restoreFullBackup, sniffImage } from "./full-backup";
export type { FullBackupPreview, FullExport, FullRestoreSummary, ImageBytes, ImageMime, ImageRefusal, ImagesSummary, ImageStorePort, RefusedImage } from "./full-backup";
export { photoTakenOn, withoutMetadata } from "./image-metadata";
export { sha256Hex } from "./hash";
export type { StoreOptions } from "./store";
export { EXPORT_COLLECTIONS, EXPORT_TABLES, exportTables, toCsv } from "./export-tables";
export type { Cell, CsvOptions, ExportOptions, ExportResult, ExportTable, SkippedRecord, TableColumn } from "./export-tables";
export { WELLNESS_COLLECTION_SCHEMAS, DailyWellnessDataSchema, dailyWellnessFromData, dailyWellnessToData } from "./wellness-records";
export { ATHLETE_PROFILE_ID, AthleteProfileDataSchema, findAthleteProfile, PROFILE_COLLECTION, PROFILE_COLLECTION_SCHEMAS, profileFromData, profileToData } from "./profile-records";
export type { ProfileLookup } from "./profile-records";
export {
  findNutritionTargets,
  KCAL_SOURCES,
  kcalReference,
  NUTRITION_TARGET_KEYS,
  NUTRITION_TARGET_LIMIT,
  NUTRITION_TARGETS_COLLECTION,
  NUTRITION_TARGETS_COLLECTION_SCHEMAS,
  NUTRITION_TARGETS_ID,
  nutritionTargetsFromData,
  nutritionTargetsToData,
} from "./nutrition-targets-records";
export type { KcalSource, NutritionLimits, NutritionTargetKey, NutritionTargets, NutritionTargetsLookup } from "./nutrition-targets-records";
export {
  findScriptReferences,
  SCRIPT_REFERENCE_KEYS,
  SCRIPT_REFERENCES_COLLECTION,
  SCRIPT_REFERENCES_COLLECTION_SCHEMAS,
  SCRIPT_REFERENCES_ID,
  scriptReferencesFromData,
  scriptReferencesToData,
} from "./script-references-records";
export type { ScriptReferenceKey, ScriptReferences, ScriptReferencesLookup } from "./script-references-records";
export {
  FILL_PREFERENCES_COLLECTION,
  FILL_PREFERENCES_COLLECTION_SCHEMAS,
  FILL_PREFERENCES_ID,
  FILL_PREFERENCES_MAX_MEALS,
  FILL_SHARE_MAX,
  FILL_SHARE_MIN,
  fillPreferencesFromData,
  fillPreferencesToData,
  findFillPreferences,
  FILL_CONSECUTIVE_DAYS_MAX,
  isFillPreferencesEmpty,
} from "./fill-preferences-records";
export type { FillPreferences, FillPreferencesLookup } from "./fill-preferences-records";
export { FOOD_MARK_KINDS, FOOD_MARK_VALUES, FOOD_MARKS_COLLECTION, FOOD_MARKS_COLLECTION_SCHEMAS, foodMarkFromData, foodMarkToData, marksFromRecords } from "./food-marks-records";
export type { FoodMark, FoodMarkSets } from "./food-marks-records";

export {
  BODY_COMPOSITION_REFERENCES_COLLECTION,
  bodyCompositionReferenceFromData,
  bodyCompositionReferenceToData,
  findBodyCompositionReferences,
  BODY_COMPOSITION_SETTINGS_COLLECTION,
  BODY_COMPOSITION_SETTINGS_ID,
  BodyCompositionSettingsDataSchema,
  bodyCompositionSettingsFromData,
  bodyCompositionSettingsToData,
  findBodyCompositionSettings,
  REFERENCE_BODY_FAT_RANGE,
  LEGACY_REFERENCE_ID,
  MAX_REFERENCES,
  REFERENCE_SOURCES,
  BODY_COMPOSITION_SETTINGS_VERSION,
  SCALE_COLLECTION_SCHEMAS,
  SCALE_MEASUREMENTS_COLLECTION,
  ScaleMeasurementDataSchema,
  scaleMeasurementFromData,
  scaleMeasurementToData,
} from "./scale-records";
export type { BodyCompositionReference, BodyCompositionSettings, BodyCompositionSettingsLookup, ReferenceSource } from "./scale-records";
export { FOOD_MICROS_COLLECTION, foodMicrosFromData, foodMicrosToData, readOffMicros } from "./food-micros-records";
export { findSpendBudget, SPENDING_SETTINGS_COLLECTION, SPENDING_SETTINGS_ID, spendBudgetFromData, spendBudgetToData } from "./spending-settings-records";
export { readOpenPrices } from "./open-prices";
export type { OpenPrice, OpenPrices } from "./open-prices";
