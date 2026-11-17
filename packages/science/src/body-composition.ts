import type { Sex } from "./energy";
import { invalid, ok, quantity, type Method, type Quantity, type Result } from "./result";
import { Checker } from "./validate";

const MATIAS: Method = { id: "SCI-BC-01", version: 1 };
const DEURENBERG: Method = { id: "SCI-BC-03", version: 1 };
const REFERENCE: Method = { id: "SCI-BC-04", version: 1 };

type Enabled = { readonly enabled: boolean };
type Estimate = { readonly ffm: Quantity<"kg">; readonly bodyFat: Quantity<"%"> };

const disabled = (id: string): Result<never> => invalid([{ field: "enabled", code: "method_disabled", message: `${id} is switched off` }]);

const bodyFatOf = (weightKg: number, ffmKg: number): number => ((weightKg - ffmKg) / weightKg) * 100;

/**
 * SCI-BC-01 (off by default): FFM and body fat from BIA, Matias 2021 (athletes, 4-compartment criterion, hand-to-foot 50 kHz).
 * `FFM = −2.261 + 0.327·H²/R + 0.525·W + 5.462·S`, H in cm, R in ohm at 50 kHz, W in kg, S = 1 male.
 * The index is H²/R: the abstract writes «Stature/Resistance», the full text of an independent study that applies the
 * equation (Bennett 2024, PMC) states «height in centimeters squared and resistance at 50 kHz … RI · 0.327» (registry).
 * `enabled` is an explicit argument: this package holds no global switch, the caller owns the setting.
 */
export function ffmFromBia(
  input: {
    readonly sex: Sex;
    readonly weightKg: number;
    readonly heightCm: number;
    readonly resistanceOhm: number;
  },
  options: Enabled,
): Result<Estimate> {
  if (options.enabled !== true) return disabled("SCI-BC-01");
  const c = new Checker();
  if (input.sex !== "male" && input.sex !== "female") c.add("sex", "out_of_range", `sex must be "male" or "female"`);
  c.weightKg("weightKg", input.weightKg);
  c.heightCentimetres("heightCm", input.heightCm);
  c.range("resistanceOhm", input.resistanceOhm, 150, 1500, "ohm");
  if (c.issues.length > 0) return invalid(c.issues);
  const ffm =
    -2.261 + (0.327 * input.heightCm ** 2) / input.resistanceOhm + 0.525 * input.weightKg +
    5.462 * (input.sex === "male" ? 1 : 0);
  const extra = { confidence: "low" } as const;
  return ok({
    ffm: quantity(ffm, "kg", "estimated", MATIAS, extra),
    bodyFat: quantity(bodyFatOf(input.weightKg, ffm), "%", "estimated", MATIAS, extra),
  });
}

/** Age range of the adult equation of Deurenberg 1991 (the paper's adult group: 16 years and older; oldest subject 83). */
export const DEURENBERG_AGE_YEARS = Object.freeze({ min: 16, max: 83 });

/**
 * SCI-BC-03 (off by default): FFM from whole-body impedance, Deurenberg 1991, adults ≥ 16 y, general population, densitometry.
 * `FFM = 0.340·10⁴·H²/Z + 15.34·H + 0.273·W − 0.127·A + 4.56·S − 12.44`, H in METRES (so 10⁴·H² is cm²), Z in ohm at 50 kHz,
 * W in kg, A in years, S = 1 male. It is the comparison equation next to SCI-BC-01: a different population and criterion,
 * so the distance between the two is part of what the person sees, not an error to hide.
 */
export function ffmDeurenberg1991(
  input: {
    readonly sex: Sex;
    readonly weightKg: number;
    readonly heightCm: number;
    readonly impedanceOhm: number;
    readonly ageYears: number;
  },
  options: Enabled,
): Result<Estimate> {
  if (options.enabled !== true) return disabled("SCI-BC-03");
  const c = new Checker();
  if (input.sex !== "male" && input.sex !== "female") c.add("sex", "out_of_range", `sex must be "male" or "female"`);
  c.weightKg("weightKg", input.weightKg);
  c.heightCentimetres("heightCm", input.heightCm);
  c.range("impedanceOhm", input.impedanceOhm, 150, 1500, "ohm");
  c.range("ageYears", input.ageYears, DEURENBERG_AGE_YEARS.min, DEURENBERG_AGE_YEARS.max, "years");
  if (c.issues.length > 0) return invalid(c.issues);
  const h = input.heightCm / 100;
  const ffm =
    (0.34e4 * h * h) / input.impedanceOhm + 15.34 * h + 0.273 * input.weightKg - 0.127 * input.ageYears +
    4.56 * (input.sex === "male" ? 1 : 0) - 12.44;
  const extra = { confidence: "low" } as const;
  return ok({
    ffm: quantity(ffm, "kg", "estimated", DEURENBERG, extra),
    bodyFat: quantity(bodyFatOf(input.weightKg, ffm), "%", "estimated", DEURENBERG, extra),
  });
}

/**
 * 95% limits of agreement for the FFM of a foot-to-foot BIA in male athletes against a 3-compartment model, ±5.15 kg
 * (Nickerson 2019, abstract). The only individual error measured on this geometry in athletes: it is shown as the band of a
 * single estimate. Averaging mornings narrows the day-to-day noise, NOT this band (it is mostly systematic).
 */
export const FOOT_TO_FOOT_FFM_LOA_KG = 5.15;
/** Most mornings averaged into one reference value (SCI-BC-04): one week. */
export const REFERENCE_MAX_SAMPLES = 14;

export interface BiaSample {
  readonly weightKg: number;
  /** |Z| at 50 kHz from the foot-to-foot scale, ohm (stands in for R: the scale gives no phase). */
  readonly impedance50kHzOhm: number;
}

export interface MethodEstimate extends Estimate {
  readonly method: Method;
}

export interface BodyCompositionEstimate {
  /** Measurements averaged. */
  readonly n: number;
  /** Mean weight of those measurements, kg (measured). */
  readonly weightKg: number;
  /** Each equation on the mean of the measurements, in registry order. */
  readonly methods: readonly MethodEstimate[];
  /** Centre of the range between the equations; `uncertainty` is that range. Low confidence, extrapolated (foot-to-foot). */
  readonly ffm: Quantity<"kg">;
  readonly bodyFat: Quantity<"%">;
  /** Individual error of ONE estimate on this geometry, ± (see FOOT_TO_FOOT_FFM_LOA_KG); in body-fat points at this weight. */
  readonly individualError: { readonly ffmKg: number; readonly bodyFatPoints: number };
}

const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / values.length;

function spread<U extends string>(values: readonly number[], unit: U): Quantity<U> {
  const low = Math.min(...values);
  const high = Math.max(...values);
  return quantity((low + high) / 2, unit, "estimated", REFERENCE, { uncertainty: { kind: "range", low, high }, confidence: "low", extrapolated: true });
}

/**
 * SCI-BC-04 (off by default): the reference estimate shown for the S400. Every equation (SCI-BC-01, SCI-BC-03) is applied to the
 * MEAN weight and the MEAN 50 kHz impedance of the in-protocol mornings the caller chose (at most REFERENCE_MAX_SAMPLES), and the
 * result is the RANGE between them, never one falsely precise number. Selection of the mornings is the caller's job (SCI-BC-02).
 */
export function bodyCompositionReference(
  input: {
    readonly sex: Sex;
    readonly heightCm: number;
    readonly ageYears: number;
    readonly samples: readonly BiaSample[];
  },
  options: Enabled,
): Result<BodyCompositionEstimate> {
  if (options.enabled !== true) return disabled("SCI-BC-04");
  const c = new Checker();
  if (input.samples.length === 0) c.add("samples", "insufficient_quality", "at least one in-protocol measurement is needed");
  if (input.samples.length > REFERENCE_MAX_SAMPLES) c.add("samples", "out_of_range", `at most ${REFERENCE_MAX_SAMPLES} measurements are averaged`);
  input.samples.forEach((s, i) => {
    c.weightKg(`samples.${i}.weightKg`, s.weightKg);
    c.range(`samples.${i}.impedance50kHzOhm`, s.impedance50kHzOhm, 150, 1500, "ohm");
  });
  if (c.issues.length > 0) return invalid(c.issues);
  const weightKg = mean(input.samples.map((s) => s.weightKg));
  const z = mean(input.samples.map((s) => s.impedance50kHzOhm));
  const matias = ffmFromBia({ sex: input.sex, weightKg, heightCm: input.heightCm, resistanceOhm: z }, { enabled: true });
  if (matias.status !== "ok") return matias;
  const deurenberg = ffmDeurenberg1991({ sex: input.sex, weightKg, heightCm: input.heightCm, impedanceOhm: z, ageYears: input.ageYears }, { enabled: true });
  if (deurenberg.status !== "ok") return deurenberg;
  const methods: MethodEstimate[] = [
    { method: MATIAS, ...matias.value },
    { method: DEURENBERG, ...deurenberg.value },
  ];
  return ok({
    n: input.samples.length,
    weightKg,
    methods,
    ffm: spread(methods.map((m) => m.ffm.value), "kg"),
    bodyFat: spread(methods.map((m) => m.bodyFat.value), "%"),
    individualError: { ffmKg: FOOT_TO_FOOT_FFM_LOA_KG, bodyFatPoints: (FOOT_TO_FOOT_FFM_LOA_KG / weightKg) * 100 },
  });
}

export interface ReferenceComparison {
  /** Estimate minus reference on the reference days, body-fat points, per equation (range low..high). */
  readonly differencePoints: { readonly low: number; readonly high: number };
  /** Current estimate with each equation shifted by its own difference on the reference days. */
  readonly calibrated: Quantity<"%">;
}

/**
 * SCI-BC-04, comparison with an external reference (DXA, skinfolds…): for each equation, the offset is the reference minus that
 * equation's estimate on the measurements around the reference day; the calibrated value is today's estimate plus that offset.
 * It removes a constant bias of device + equation for this person; it does not remove day-to-day noise or a bias that changes.
 */
export function compareWithReference(
  current: BodyCompositionEstimate,
  atReference: BodyCompositionEstimate,
  referenceBodyFatPercent: number,
): Result<ReferenceComparison> {
  const c = new Checker();
  c.range("referenceBodyFatPercent", referenceBodyFatPercent, 2, 70, "%");
  if (current.methods.length !== atReference.methods.length || current.methods.some((m, i) => m.method.id !== atReference.methods[i]?.method.id)) {
    c.add("methods", "out_of_range", "the two estimates must use the same equations");
  }
  if (c.issues.length > 0) return invalid(c.issues);
  const differences = atReference.methods.map((m) => m.bodyFat.value - referenceBodyFatPercent);
  const calibrated = current.methods.map((m, i) => m.bodyFat.value - (differences[i] as number));
  return ok({
    differencePoints: { low: Math.min(...differences), high: Math.max(...differences) },
    calibrated: spread(calibrated, "%"),
  });
}
