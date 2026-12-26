import { invalid, ok, quantity, type Method, type Quantity, type Result } from "./result";
import { ols } from "./regression";
import { Checker, KJ_PER_KCAL } from "./validate";

const method = (id: Method["id"]): Method => ({ id, version: 1 });

export type Sex = "male" | "female";

/** Population of the ten Haaf & Weijs 2014 derivation: outside it the equation is an extrapolation. */
const TEN_HAAF_AGE_MIN = 18;
const TEN_HAAF_AGE_MAX = 35;

function checkSex(c: Checker, sex: Sex): void {
  if (sex !== "male" && sex !== "female") c.add("sex", "out_of_range", `sex must be "male" or "female"`);
}

/** SCI-EN-01: RMR from weight, height, age and sex (ten Haaf & Weijs 2014). Height in metres. */
export function rmrFromWeight(input: {
  readonly sex: Sex;
  readonly weightKg: number;
  readonly heightM: number;
  readonly ageYears: number;
}): Result<Quantity<"kcal/d">> {
  const c = new Checker();
  checkSex(c, input.sex);
  c.weightKg("weightKg", input.weightKg);
  c.heightMetres("heightM", input.heightM);
  c.range("ageYears", input.ageYears, 18, 100, "years");
  if (c.issues.length > 0) return invalid(c.issues);
  const kj =
    49.94 * input.weightKg + 2459.053 * input.heightM - 34.014 * input.ageYears +
    799.257 * (input.sex === "male" ? 1 : 0) + 122.502;
  const extrapolated = input.ageYears < TEN_HAAF_AGE_MIN || input.ageYears > TEN_HAAF_AGE_MAX;
  return ok(quantity(kj / KJ_PER_KCAL, "kcal/d", "derived", method("SCI-EN-01"), extrapolated ? { extrapolated: true } : {}));
}

/** SCI-EN-02: RMR from fat-free mass. Only for FFM from a reference method (DXA, plethysmography, 4C), never the S400. */
export function rmrFromFfm(input: { readonly ffmKg: number }): Result<Quantity<"kcal/d">> {
  const c = new Checker();
  c.range("ffmKg", input.ffmKg, 20, 150, "kg");
  if (c.issues.length > 0) return invalid(c.issues);
  return ok(quantity((95.272 * input.ffmKg + 2026.161) / KJ_PER_KCAL, "kcal/d", "derived", method("SCI-EN-02")));
}

const TEF_FRACTION = 0.1;
const TEF_FRACTION_LOW = 0.05;
const TEF_FRACTION_HIGH = 0.15;

/**
 * SCI-EN-03: TEF = 10% of the recorded intake; for an unrecorded day (`null`, which is not 0) 10% of TDEE.
 * The band is the 5-15% range of mixed diets. No macronutrient correction (weak evidence, see registry).
 */
export function tef(input: {
  readonly intakeKcal: number | null;
  readonly tdeeKcal: number | null;
}): Result<Quantity<"kcal/d">> {
  const c = new Checker();
  if (input.intakeKcal !== null) c.range("intakeKcal", input.intakeKcal, 0, 15000, "kcal");
  else if (input.tdeeKcal === null) c.add("tdeeKcal", "not_finite", "an unrecorded day needs tdeeKcal");
  else c.positive("tdeeKcal", input.tdeeKcal, 15000, "kcal");
  if (c.issues.length > 0) return invalid(c.issues);
  const base = (input.intakeKcal ?? input.tdeeKcal) as number;
  return ok(
    quantity(TEF_FRACTION * base, "kcal/d", "estimated", method("SCI-EN-03"), {
      uncertainty: { kind: "range", low: TEF_FRACTION_LOW * base, high: TEF_FRACTION_HIGH * base },
    }),
  );
}

export interface GrossNet {
  readonly gross: Quantity<"kcal">;
  readonly net: Quantity<"kcal">;
}

/**
 * SCI-EN-04: exercise energy from MET. gross = MET * W * t (1 MET = 1 kcal/kg/h); net removes the
 * individual resting cost of the same hours (RMR/24 * t), already counted once in the TDEE.
 * Net is literal: it is negative for a MET below RMR/(24*W).
 */
export function eat(input: {
  readonly met: number;
  readonly weightKg: number;
  readonly durationMin: number;
  readonly rmrKcalPerDay: number;
}): Result<GrossNet> {
  const c = new Checker();
  c.positive("met", input.met, 30, "MET");
  c.weightKg("weightKg", input.weightKg);
  c.range("durationMin", input.durationMin, 0, 1440, "min");
  c.positive("rmrKcalPerDay", input.rmrKcalPerDay, 6000, "kcal/d");
  if (c.issues.length > 0) return invalid(c.issues);
  const hours = input.durationMin / 60;
  const gross = input.met * input.weightKg * hours;
  const net = gross - (input.rmrKcalPerDay / 24) * hours;
  const m = method("SCI-EN-04");
  return ok({ gross: quantity(gross, "kcal", "estimated", m), net: quantity(net, "kcal", "estimated", m) });
}

/** Cadence at which walking costs 3 MET (Tudor-Locke 2019, CADENCE-Adults). */
const STEPS_PER_MIN = 100;
const WALKING_MET = 3;

/** Steps already inside a counted activity: given directly, or as the activity duration when the device cannot separate them. */
export type StepExclusion =
  | { readonly kind: "steps"; readonly steps: number }
  | { readonly kind: "minutes"; readonly minutes: number };

/**
 * SCI-EN-05: NEAT from steps at 100 steps/min and 3 MET. A heuristic with low confidence that tends to
 * overestimate; the calibration absorbs the bias. Steps inside counted EAT windows are removed first.
 */
export function neatFromSteps(input: {
  readonly steps: number;
  readonly weightKg: number;
  readonly rmrKcalPerDay: number;
  readonly excluded?: StepExclusion;
}): Result<GrossNet> {
  const c = new Checker();
  c.range("steps", input.steps, 0, 200000, "steps");
  c.weightKg("weightKg", input.weightKg);
  c.positive("rmrKcalPerDay", input.rmrKcalPerDay, 6000, "kcal/d");
  let excludedSteps = 0;
  if (input.excluded?.kind === "steps") {
    if (c.range("excluded.steps", input.excluded.steps, 0, 200000, "steps")) excludedSteps = input.excluded.steps;
  } else if (input.excluded?.kind === "minutes") {
    if (c.range("excluded.minutes", input.excluded.minutes, 0, 1440, "min")) excludedSteps = input.excluded.minutes * STEPS_PER_MIN;
  }
  if (c.issues.length > 0) return invalid(c.issues);
  const walkingMin = Math.max(0, input.steps - excludedSteps) / STEPS_PER_MIN;
  const gross = (WALKING_MET * input.weightKg * walkingMin) / 60;
  const net = gross - (input.rmrKcalPerDay / 1440) * walkingMin;
  const m = method("SCI-EN-05");
  const extra = { confidence: "low" } as const;
  return ok({ gross: quantity(gross, "kcal", "estimated", m, extra), net: quantity(net, "kcal", "estimated", m, extra) });
}

/**
 * SCI-EN-06, factorial: TDEE = RMR + TEF + NEAT_net + EAT_net. With an unrecorded day (`intakeKcal` null)
 * TEF = 10% of TDEE, so TDEE = (RMR + NEAT_net + EAT_net) / 0.9 (closed form of the same equation).
 */
export function tdeeFactorial(input: {
  readonly rmrKcalPerDay: number;
  readonly neatNetKcal: number;
  readonly eatNetKcal: number;
  readonly intakeKcal: number | null;
}): Result<{ readonly tdee: Quantity<"kcal/d">; readonly tef: Quantity<"kcal/d"> }> {
  const c = new Checker();
  c.positive("rmrKcalPerDay", input.rmrKcalPerDay, 6000, "kcal/d");
  c.finite("neatNetKcal", input.neatNetKcal);
  c.finite("eatNetKcal", input.eatNetKcal);
  if (input.intakeKcal !== null) c.range("intakeKcal", input.intakeKcal, 0, 15000, "kcal");
  if (c.issues.length > 0) return invalid(c.issues);
  const rest = input.rmrKcalPerDay + input.neatNetKcal + input.eatNetKcal;
  const tdeeKcal = input.intakeKcal === null ? rest / (1 - TEF_FRACTION) : rest + TEF_FRACTION * input.intakeKcal;
  const tefResult = tef({ intakeKcal: input.intakeKcal, tdeeKcal: input.intakeKcal === null ? tdeeKcal : null });
  if (tefResult.status === "invalid") return tefResult;
  return ok({ tdee: quantity(tdeeKcal, "kcal/d", "derived", method("SCI-EN-06")), tef: tefResult.value });
}

/** Energy density of fat and of lean tissue, MJ/kg (Hall 2011). */
const RHO_FAT_MJ = 39.5;
const RHO_LEAN_MJ = 7.6;
/** Default fraction of weight change that is fat, with the uncertainty interval of the registry. */
export const FAT_FRACTION_DEFAULT = 0.5;
const FAT_FRACTION_LOW = 0.3;
const FAT_FRACTION_HIGH = 0.7;

/** Energy density of a weight change, kcal per kg, for a fat fraction f in [0, 1]. */
export function energyDensityKcalPerKg(fatFraction: number): number {
  return ((fatFraction * RHO_FAT_MJ + (1 - fatFraction) * RHO_LEAN_MJ) * 1000) / KJ_PER_KCAL;
}

/**
 * An energy amount expressed as kilograms of body-weight change at the registry's density (SCI-EN-06): an ENERGY EQUIVALENCE, not a
 * forecast of fat lost or gained (the real change depends on water, lean mass and adaptation). `low` and `high` are the kilograms at
 * the two ends of the registry's interval for the fat fraction (0.3-0.7); the value is at the default fraction. The sign follows `kcal`.
 */
export function energyEquivalentKg(kcal: number): Result<{ readonly value: number; readonly low: number; readonly high: number }> {
  const c = new Checker();
  c.finite("kcal", kcal);
  if (c.issues.length > 0) return invalid(c.issues);
  const at = (f: number): number => kcal / energyDensityKcalPerKg(f);
  const a = at(FAT_FRACTION_LOW);
  const b = at(FAT_FRACTION_HIGH);
  return ok({ value: at(FAT_FRACTION_DEFAULT), low: Math.min(a, b), high: Math.max(a, b) });
}

/**
 * SCI-EN-06, identity: TDEE_obs = EI_mean - rho * dW/dt, with the registry uncertainty
 * sigma^2 = (rho * sigma_slope)^2 + (dW/dt * sigma_rho)^2. sigma_rho is the half-width of rho over
 * the f interval 0.3-0.7 (interpretation of "sigma_rho from the interval of f").
 */
export function energyBalanceTdee(input: {
  readonly meanIntakeKcal: number;
  readonly slopeKgPerDay: number;
  readonly slopeSigmaKgPerDay: number;
  readonly fatFraction?: number;
}): Result<Quantity<"kcal/d">> {
  const c = new Checker();
  c.positive("meanIntakeKcal", input.meanIntakeKcal, 15000, "kcal");
  c.range("slopeKgPerDay", input.slopeKgPerDay, -0.5, 0.5, "kg/d");
  c.range("slopeSigmaKgPerDay", input.slopeSigmaKgPerDay, 0, 0.5, "kg/d");
  const f = input.fatFraction ?? FAT_FRACTION_DEFAULT;
  c.range("fatFraction", f, 0, 1, "");
  if (c.issues.length > 0) return invalid(c.issues);
  const rho = energyDensityKcalPerKg(f);
  const sigmaRho = (energyDensityKcalPerKg(FAT_FRACTION_HIGH) - energyDensityKcalPerKg(FAT_FRACTION_LOW)) / 2;
  const sigma = Math.hypot(rho * input.slopeSigmaKgPerDay, input.slopeKgPerDay * sigmaRho);
  const value = input.meanIntakeKcal - rho * input.slopeKgPerDay;
  return ok(quantity(value, "kcal/d", "derived", method("SCI-EN-06"), { uncertainty: { kind: "sigma", sigma } }));
}

/** Quality rules of the registry (engineering choices): window, weigh-ins, diary completeness. */
export const QUALITY_MIN_WINDOW_DAYS = 14;
export const QUALITY_MIN_WEIGH_INS = 10;
export const QUALITY_MIN_DIARY_SHARE = 0.8;

export interface WeighIn {
  /** Whole days since the window start (0 = first day). */
  readonly day: number;
  readonly kg: number;
}

/**
 * SCI-EN-06 over a window: least-squares slope of the morning weigh-ins plus the identity above.
 * When the quality rules fail the result is invalid ("insufficient_quality") and only TDEE_f is shown.
 */
export function observedTdee(input: {
  readonly windowDays: number;
  readonly weighIns: readonly WeighIn[];
  readonly diaryDays: number;
  readonly meanIntakeKcal: number;
  readonly fatFraction?: number;
}): Result<{ readonly tdee: Quantity<"kcal/d">; readonly slope: Quantity<"kg/d"> }> {
  const c = new Checker();
  if (c.integer("windowDays", input.windowDays, 1, 365)) {
    if (input.windowDays < QUALITY_MIN_WINDOW_DAYS) {
      c.add("windowDays", "insufficient_quality", `window must span at least ${QUALITY_MIN_WINDOW_DAYS} days`);
    }
    if (c.integer("diaryDays", input.diaryDays, 0, input.windowDays) && input.diaryDays < QUALITY_MIN_DIARY_SHARE * input.windowDays) {
      c.add("diaryDays", "insufficient_quality", `at least ${QUALITY_MIN_DIARY_SHARE * 100}% of the days need a complete diary`);
    }
    for (const w of input.weighIns) {
      c.integer("weighIns.day", w.day, 0, input.windowDays - 1);
      c.weightKg("weighIns.kg", w.kg);
    }
  }
  if (input.weighIns.length < QUALITY_MIN_WEIGH_INS) {
    c.add("weighIns", "insufficient_quality", `at least ${QUALITY_MIN_WEIGH_INS} weigh-ins are needed`);
  }
  if (c.issues.length > 0) return invalid(c.issues);
  const fit = ols(input.weighIns.map((w) => w.day), input.weighIns.map((w) => w.kg));
  if (fit === null) return invalid([{ field: "weighIns", code: "insufficient_quality", message: "weigh-ins need at least two distinct days" }]);
  // Standard error of the slope: sqrt(s^2 / Sxx) with s^2 = SSR / (n - 2).
  const slopeSigma = Math.sqrt(fit.ssr / (fit.n - 2) / fit.sxx);
  const tdee = energyBalanceTdee({
    meanIntakeKcal: input.meanIntakeKcal,
    slopeKgPerDay: fit.slope,
    slopeSigmaKgPerDay: slopeSigma,
    ...(input.fatFraction === undefined ? {} : { fatFraction: input.fatFraction }),
  });
  if (tdee.status === "invalid") return tdee;
  return ok({
    tdee: tdee.value,
    slope: quantity(fit.slope, "kg/d", "derived", method("SCI-EN-06"), { uncertainty: { kind: "sigma", sigma: slopeSigma } }),
  });
}
