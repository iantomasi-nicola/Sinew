import type { BodyCompositionReference, BodyCompositionSettingsLookup } from "@sinew/data";
import { addDays, daysBetween, type IsoDate, type ScaleMeasurement } from "@sinew/domain";
import { bodyCompositionReference, calibrateWithReferences, REFERENCE_MAX_SAMPLES, type BiaSample, type BodyCompositionEstimate, type Issue, type ReferenceCalibration, type ReferenceCandidate } from "@sinew/science";
import { ageOn, type ProfileRead } from "../progress/profile";

/*
  What the body-composition card shows, as plain data (SCI-BC-04, SCI-BC-05). Nothing here reads the clock or the store.
  Only IN-PROTOCOL measurements with the 50 kHz impedance count (SCI-BC-02); out-of-protocol ones stay saved and visible
  elsewhere but never move the estimate.
*/

/** Days of mornings averaged into the estimate, ending on the latest in-protocol morning (one week). */
export const ESTIMATE_WINDOW_DAYS = 7;
/** An external reference is compared with the in-protocol mornings at most this many days away from it. */
export const REFERENCE_MATCH_DAYS = 3;

/** What became of one saved reference: `used` in the calibration, `outranked` by DXA/skinfolds, `older` (past 90 days or beyond the latest 5), or `no-mornings` to compare it with. */
export type ReferenceStatus = "used" | "outranked" | "older" | "no-mornings";

export interface ReferenceView {
  /** Every saved reference, newest first, with its status. */
  readonly items: readonly { readonly reference: BodyCompositionReference; readonly status: ReferenceStatus }[];
  /** The calibration of the references used; null when there is none to use. */
  readonly calibration: ReferenceCalibration | null;
}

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
      readonly references: ReferenceView;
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
  const to = last.day;
  return { kind: "ready", estimate: current.value, from: first.day, to, references: referencesOf(settings.settings.references, measurements, current.value, to, estimateAt) };
}

function referencesOf(
  saved: readonly BodyCompositionReference[],
  measurements: readonly ScaleMeasurement[],
  current: BodyCompositionEstimate,
  to: IsoDate,
  estimateAt: (samples: readonly BiaSample[], day: IsoDate) => ReturnType<typeof bodyCompositionReference>,
): ReferenceView {
  const newest = saved.slice().sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? 1 : -1));
  const candidates: { readonly reference: BodyCompositionReference; readonly candidate: ReferenceCandidate }[] = [];
  const status = new Map<string, ReferenceStatus>();
  for (const reference of newest) {
    const around = referenceWindow(measurements, reference.day);
    const then = around.length === 0 ? null : estimateAt(around.map(sample), reference.day);
    if (then === null || then.status !== "ok") {
      status.set(reference.id, "no-mornings");
      continue;
    }
    candidates.push({ reference, candidate: { source: reference.source, bodyFatPercent: reference.bodyFatPercent, ageDays: Math.abs(daysBetween(reference.day, to)), atReference: then.value } });
  }
  const calibration = calibrateWithReferences(current, candidates.map((c) => c.candidate), { enabled: true });
  const result = calibration.status === "ok" ? calibration.value : null;
  candidates.forEach((c, i) => {
    status.set(c.reference.id, result === null ? "older" : result.used.includes(i) ? "used" : result.outranked.includes(i) ? "outranked" : "older");
  });
  return { items: newest.map((reference) => ({ reference, status: status.get(reference.id) ?? "older" })), calibration: result };
}

export type CompositionTrendPoint = Readonly<{
  /** Last day of the week the point covers. */
  end: IsoDate;
  /** Mornings averaged in that week. */
  n: number;
  /** Centre of the range between the equations, % (the same number the card shows for the latest week). */
  bodyFat: number;
  low: number;
  high: number;
}>;

export type CompositionTrend =
  | { readonly kind: "off" }
  | { readonly kind: "needs-profile" }
  | { readonly kind: "no-data" }
  | { readonly kind: "ready"; readonly points: readonly CompositionTrendPoint[] };

/**
 * The estimate over time (SNW-1242): one point per week, weeks counted back from the latest in-protocol morning, each the SAME
 * estimate the card gives (`bodyCompositionReference` on the mean of that week's in-protocol mornings). A week with no morning has
 * no point (a gap, never a zero); a week the equations refuse has none either. Oldest first, at most `weeks` weeks.
 */
export function compositionTrend(measurements: readonly ScaleMeasurement[], settings: BodyCompositionSettingsLookup, profile: ProfileRead, weeks: number): CompositionTrend {
  if (settings.status !== "ok" || !settings.settings.estimateEnabled) return { kind: "off" };
  if (profile.status !== "ok") return { kind: "needs-profile" };
  const usableOnes = measurements.filter(usable).sort(newestFirst);
  const latest = usableOnes[0];
  if (latest === undefined) return { kind: "no-data" };
  const { sex, heightCm, birthDate } = profile.profile;
  const points: CompositionTrendPoint[] = [];
  for (let week = 0; week < weeks; week += 1) {
    const end = addDays(latest.day, -ESTIMATE_WINDOW_DAYS * week);
    const inWeek = usableOnes.filter((m) => daysBetween(m.day, end) >= 0 && daysBetween(m.day, end) < ESTIMATE_WINDOW_DAYS).slice(0, REFERENCE_MAX_SAMPLES);
    const newest = inWeek[0];
    if (newest === undefined) continue;
    const ageYears = ageOn(birthDate, newest.day);
    const made = bodyCompositionReference({ sex, heightCm, ageYears: ageYears ?? Number.NaN, samples: inWeek.map(sample) }, { enabled: true });
    if (made.status !== "ok") continue;
    const band = made.value.bodyFat.uncertainty;
    if (band?.kind !== "range") continue;
    points.push({ end, n: inWeek.length, bodyFat: made.value.bodyFat.value, low: band.low, high: band.high });
  }
  return points.length === 0 ? { kind: "no-data" } : { kind: "ready", points: points.reverse() };
}
