import type { BodyCompositionReference, BodyCompositionSettingsLookup } from "@sinew/data";
import { daysBetween, type IsoDate, type ScaleMeasurement } from "@sinew/domain";
import { bodyCompositionReference, compareWithReference, REFERENCE_MAX_SAMPLES, type BiaSample, type BodyCompositionEstimate, type Issue, type ReferenceComparison } from "@sinew/science";
import { ageOn, type ProfileRead } from "../progress/profile";

/*
  What the body-composition card shows, as plain data (SCI-BC-04). Nothing here reads the clock or the store.
  Only IN-PROTOCOL measurements with the 50 kHz impedance count (SCI-BC-02); out-of-protocol ones stay saved and visible
  elsewhere but never move the estimate.
*/

/** Days of mornings averaged into the estimate, ending on the latest in-protocol morning (one week). */
export const ESTIMATE_WINDOW_DAYS = 7;
/** An external reference is compared with the in-protocol mornings at most this many days away from it. */
export const REFERENCE_MATCH_DAYS = 3;

export type ReferenceView =
  | { readonly kind: "compared"; readonly reference: BodyCompositionReference; readonly comparison: ReferenceComparison; readonly n: number }
  | { readonly kind: "no-mornings"; readonly reference: BodyCompositionReference };

export type CompositionView =
  | { readonly kind: "off" }
  | { readonly kind: "needs-profile" }
  | { readonly kind: "no-data" }
  | { readonly kind: "refused"; readonly issues: readonly Issue[] }
  | {
      readonly kind: "ready";
      readonly estimate: BodyCompositionEstimate;
      readonly from: IsoDate;
      readonly to: IsoDate;
      readonly reference: ReferenceView | null;
    };

const usable = (m: ScaleMeasurement): m is ScaleMeasurement & { readonly impedance50kHzOhm: number } => m.standard && m.impedance50kHzOhm !== undefined;

const sample = (m: ScaleMeasurement & { readonly impedance50kHzOhm: number }): BiaSample => ({ weightKg: m.weightKg, impedance50kHzOhm: m.impedance50kHzOhm });

const newestFirst = (a: ScaleMeasurement, b: ScaleMeasurement): number => (a.day === b.day ? b.minuteOfDay - a.minuteOfDay : a.day < b.day ? 1 : -1);

/** The in-protocol mornings of the week ending on the latest one, newest first, at most REFERENCE_MAX_SAMPLES. */
export function latestWindow(measurements: readonly ScaleMeasurement[]): readonly (ScaleMeasurement & { readonly impedance50kHzOhm: number })[] {
  const sorted = measurements.filter(usable).sort(newestFirst);
  const last = sorted[0];
  if (last === undefined) return [];
  return sorted.filter((m) => daysBetween(m.day, last.day) < ESTIMATE_WINDOW_DAYS).slice(0, REFERENCE_MAX_SAMPLES);
}

/** The in-protocol mornings within REFERENCE_MATCH_DAYS of the reference day, closest first. */
export function referenceWindow(measurements: readonly ScaleMeasurement[], day: IsoDate): readonly (ScaleMeasurement & { readonly impedance50kHzOhm: number })[] {
  const distance = (m: ScaleMeasurement): number => Math.abs(daysBetween(day, m.day));
  return measurements
    .filter(usable)
    .filter((m) => distance(m) <= REFERENCE_MATCH_DAYS)
    .sort((a, b) => distance(a) - distance(b) || newestFirst(a, b))
    .slice(0, REFERENCE_MAX_SAMPLES);
}

export function compositionView(measurements: readonly ScaleMeasurement[], settings: BodyCompositionSettingsLookup, profile: ProfileRead): CompositionView {
  if (settings.status !== "ok" || !settings.settings.estimateEnabled) return { kind: "off" };
  if (profile.status !== "ok") return { kind: "needs-profile" };
  const window = latestWindow(measurements);
  const first = window.at(-1);
  const last = window[0];
  if (first === undefined || last === undefined) return { kind: "no-data" };
  const { sex, heightCm, birthDate } = profile.profile;
  const estimateAt = (samples: readonly BiaSample[], day: IsoDate) => {
    const ageYears = ageOn(birthDate, day);
    return bodyCompositionReference({ sex, heightCm, ageYears: ageYears ?? Number.NaN, samples }, { enabled: true });
  };
  const current = estimateAt(window.map(sample), last.day);
  if (current.status !== "ok") return { kind: "refused", issues: current.issues };
  return { kind: "ready", estimate: current.value, from: first.day, to: last.day, reference: referenceOf(settings.settings.reference, measurements, current.value, estimateAt) };
}

function referenceOf(
  reference: BodyCompositionReference | undefined,
  measurements: readonly ScaleMeasurement[],
  current: BodyCompositionEstimate,
  estimateAt: (samples: readonly BiaSample[], day: IsoDate) => ReturnType<typeof bodyCompositionReference>,
): ReferenceView | null {
  if (reference === undefined) return null;
  const around = referenceWindow(measurements, reference.day);
  if (around.length === 0) return { kind: "no-mornings", reference };
  const then = estimateAt(around.map(sample), reference.day);
  if (then.status !== "ok") return { kind: "no-mornings", reference };
  const comparison = compareWithReference(current, then.value, reference.bodyFatPercent);
  return comparison.status === "ok" ? { kind: "compared", reference, comparison: comparison.value, n: around.length } : { kind: "no-mornings", reference };
}
