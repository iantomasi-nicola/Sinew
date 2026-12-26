export {
  bodyCompositionReference,
  calibrateWithReferences,
  DEURENBERG_AGE_YEARS,
  ffmDeurenberg1991,
  ffmFromBia,
  FOOT_TO_FOOT_FFM_LOA_KG,
  REFERENCE_MAX_SAMPLES,
  REFERENCE_MAX_USED,
  REFERENCE_RECENCY_DAYS,
  REFERENCE_SOURCES,
  type BiaSample,
  type BodyCompositionEstimate,
  type MethodEstimate,
  type CalibrationBasis,
  type ReferenceCalibration,
  type ReferenceCandidate,
  type ReferenceSource,
} from "./body-composition";
export { compendiumEnergy, compendiumMet, compendiumTable, MPH_IN_MS, YARD_IN_M, type CompendiumEnergy, type MetChoice } from "./compendium";
export { COMPENDIUM_SPORTS, type CompendiumEntry, type CompendiumSport, type CompendiumTable } from "./compendium-2024";
export {
  deviceExerciseEnergy,
  RUNNING_COST_ML_PER_KG_M,
  RUNNING_SPEED_MAX_MS,
  RUNNING_SPEED_MIN_MS,
  runningEnergy,
  sessionEnergy,
  STEPS_PER_MIN_RUNNING,
  STEPS_PER_MIN_WALKING,
  type SessionEnergy,
  type SessionKind,
} from "./exercise";
export {
  eat,
  energyBalanceTdee,
  energyDensityKcalPerKg,
  energyEquivalentKg,
  FAT_FRACTION_DEFAULT,
  neatFromSteps,
  observedTdee,
  QUALITY_MIN_DIARY_SHARE,
  QUALITY_MIN_WEIGH_INS,
  QUALITY_MIN_WINDOW_DAYS,
  rmrFromFfm,
  rmrFromWeight,
  tdeeFactorial,
  tef,
  type GrossNet,
  type Sex,
  type StepExclusion,
  type WeighIn,
} from "./energy";
export {
  invalid,
  ok,
  type Issue,
  type IssueCode,
  type Method,
  type Quantity,
  type Range,
  type Result,
  type Uncertainty,
} from "./result";
export { CRITICAL_SPEED_MAX_M, CRITICAL_SPEED_MIN_M, criticalSpeed, type Effort } from "./running";
export { microReferences, retinolEquivalents, type MicroPerson, type MicroReferenceValue, type RangeReason, type ReferenceKind } from "./micronutrients";
export { PROTEIN_G_PER_KG, PROTEIN_HIGH_G_PER_KG, PROTEIN_LOW_G_PER_KG, proteinTarget, type ProteinInput, type ProteinTarget } from "./protein";
export { FUEL_BEFORE_FROM_MIN, FUEL_CARBS_FROM_MIN, FUEL_LONG_FROM_MIN, FUEL_MAX_MINUTES, FUEL_SODIUM_FROM_MIN, fuelPlan, rehydration, SINGLE_CARB_LIMIT_G_H, type FuelInput, type FuelPlan } from "./fueling";
export { CAFFEINE_DAILY_SAFE_MG, CAFFEINE_SINGLE_SAFE_MG, SUPPLEMENT_EVIDENCE_IDS, supplementDoses, type SupplementDose, type SupplementEvidenceId } from "./supplements";
export { LOAD_PREVIOUS_WEEKS, sessionLoad, weeklyLoad, type LoadSession, type WeekLoad, type WeeklyLoad } from "./training-load";
export { HRV_MIN_RECORDINGS_PER_WEEK, meanRmssd, SHORT_SLEEP_MINUTES, shortNights, type ShortNights } from "./wellness";
