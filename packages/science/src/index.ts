export {
  bodyCompositionReference,
  compareWithReference,
  DEURENBERG_AGE_YEARS,
  ffmDeurenberg1991,
  ffmFromBia,
  FOOT_TO_FOOT_FFM_LOA_KG,
  REFERENCE_MAX_SAMPLES,
  type BiaSample,
  type BodyCompositionEstimate,
  type MethodEstimate,
  type ReferenceComparison,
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
  type Result,
  type Uncertainty,
} from "./result";
export { criticalSpeed, HALF_MARATHON_M, riegelPrediction, type Effort } from "./running";
