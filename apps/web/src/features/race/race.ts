import { addDays, daysBetween, type Activity, type IsoDate, type PersonalRecord, type PlannedWorkout, type RaceGoal } from "@sinew/domain";
import { HALF_MARATHON_M, RIEGEL_MIN_M, riegelPrediction } from "@sinew/science";
import { distanceOf } from "../training/records";

/*
  The pure half of «Preparazione gara». The forecast is NOT a formula of its own: it is `riegelPrediction` of @sinew/science (SCI-TR-03,
  k = 1.07, band 1.06–1.08, refused beyond the half marathon) applied to the person's recent efforts. Everything here is selection,
  bookkeeping and arithmetic on a given total time; nothing is stored, so nothing can go stale.
*/

/** Efforts shorter than this are too far from a 10 km race for the exponent to mean anything; longer than the half marathon is outside the validated range. */
export const EFFORT_MIN_M = RIEGEL_MIN_M;
export const EFFORT_MAX_M = HALF_MARATHON_M;
/** Only the last eight weeks describe today's fitness. */
export const RECENT_DAYS = 56;

export type EffortOrigin = "activity" | "record";

export interface RaceEffort {
  readonly origin: EffortOrigin;
  readonly id: string;
  readonly day: IsoDate;
  readonly distanceMeters: number;
  readonly timeSeconds: number;
}

/** The recent running efforts from the log (activities of any source) and from the best times the person recorded (a «5 km» test result). */
export function recentEfforts(activities: readonly Activity[], records: readonly PersonalRecord[], today: IsoDate): readonly RaceEffort[] {
  const from = addDays(today, -RECENT_DAYS);
  const inWindow = (day: IsoDate): boolean => day >= from && day <= today;
  const fits = (m: number): boolean => m >= EFFORT_MIN_M && m <= EFFORT_MAX_M;
  const out: RaceEffort[] = [];
  for (const a of activities) {
    if (a.sport !== "running" || a.distanceMeters === undefined || !fits(a.distanceMeters) || !inWindow(a.day)) continue;
    out.push({ origin: "activity", id: a.id, day: a.day, distanceMeters: a.distanceMeters, timeSeconds: a.durationSeconds });
  }
  for (const r of records) {
    if (r.kind !== "best-time" || !inWindow(r.day)) continue;
    const m = distanceOf(r.subject);
    if (m === null || !fits(m)) continue;
    out.push({ origin: "record", id: r.id, day: r.day, distanceMeters: m, timeSeconds: r.value });
  }
  return out;
}

export interface UsedEffort extends RaceEffort {
  readonly predictedSeconds: number;
  readonly lowSeconds: number;
  readonly highSeconds: number;
}

export type Forecast =
  | {
      readonly status: "ready";
      readonly seconds: number;
      readonly lowSeconds: number;
      readonly highSeconds: number;
      /** The effort the number comes from: the one that predicts the fastest time. */
      readonly basis: UsedEffort;
      /** Every effort that was looked at, fastest prediction first. */
      readonly efforts: readonly UsedEffort[];
      readonly provenance: "estimated";
      readonly method: "SCI-TR-03";
      /** The day of the newest effort used. */
      readonly asOf: IsoDate;
    }
  | { readonly status: "beyond-half-marathon" }
  /** Under 3 km the formula was never checked. */
  | { readonly status: "too-short" }
  | { readonly status: "insufficient" };

/**
 * The finishing-time forecast for `targetMeters`. Each recent effort predicts a time by Riegel; the number shown is the fastest prediction,
 * because a training run is rarely all-out and only a maximal effort says what the person can do. The band is that effort's own 1.06–1.08
 * band, so it does not hide that the real figure may be better. With no usable effort there is NO number: the caller asks for a test.
 */
export function forecastRace(targetMeters: number, efforts: readonly RaceEffort[]): Forecast {
  if (targetMeters > HALF_MARATHON_M) return { status: "beyond-half-marathon" };
  if (targetMeters < RIEGEL_MIN_M) return { status: "too-short" };
  const used: UsedEffort[] = [];
  for (const e of efforts) {
    const p = riegelPrediction({ knownTimeS: e.timeSeconds, knownDistanceM: e.distanceMeters, targetDistanceM: targetMeters });
    if (p.status !== "ok") continue;
    const band = p.value.uncertainty;
    if (band === undefined || band.kind !== "range") continue;
    used.push({ ...e, predictedSeconds: p.value.value, lowSeconds: band.low, highSeconds: band.high });
  }
  if (used.length === 0) return { status: "insufficient" };
  used.sort((a, b) => a.predictedSeconds - b.predictedSeconds || a.id.localeCompare(b.id));
  const basis = used[0] as UsedEffort;
  const asOf = used.reduce((latest, e) => (e.day > latest ? e.day : latest), basis.day);
  return { status: "ready", seconds: basis.predictedSeconds, lowSeconds: basis.lowSeconds, highSeconds: basis.highSeconds, basis, efforts: used, provenance: "estimated", method: "SCI-TR-03", asOf };
}

// ---------------------------------------------------------------------------------------------
// Pacing
// ---------------------------------------------------------------------------------------------

export type PaceMode = "even" | "negative";
/** A negative split is a CHOICE of race plan, not a prediction: the first half is run 2 % slower than the mean pace, the second 2 % faster. */
export const NEGATIVE_SPLIT_SHARE = 0.02;

export interface Split {
  /** 1-based; the last one may be shorter than a kilometre. */
  readonly index: number;
  readonly fromMeters: number;
  readonly toMeters: number;
  readonly seconds: number;
  readonly cumulativeSeconds: number;
  /** Seconds per kilometre over this segment. */
  readonly paceSecondsPerKm: number;
}

/** One row per kilometre (the last partial). Times add up to `totalSeconds` exactly; with `negative` the second half is faster than the first. */
export function raceSplits(distanceMeters: number, totalSeconds: number, mode: PaceMode): readonly Split[] {
  const segments: { from: number; to: number; weight: number }[] = [];
  for (let from = 0; from < distanceMeters; from += 1000) {
    const to = Math.min(from + 1000, distanceMeters);
    const mid = (from + to) / 2;
    const factor = mode === "even" ? 1 : mid < distanceMeters / 2 ? 1 + NEGATIVE_SPLIT_SHARE : 1 - NEGATIVE_SPLIT_SHARE;
    segments.push({ from, to, weight: (to - from) * factor });
  }
  const sum = segments.reduce((acc, s) => acc + s.weight, 0);
  let cumulative = 0;
  return segments.map((s, i) => {
    const seconds = (totalSeconds * s.weight) / sum;
    cumulative += seconds;
    return { index: i + 1, fromMeters: s.from, toMeters: s.to, seconds, cumulativeSeconds: cumulative, paceSecondsPerKm: (seconds / (s.to - s.from)) * 1000 };
  });
}

/** Mean pace over the whole race, seconds per kilometre. */
export const meanPace = (distanceMeters: number, totalSeconds: number): number => (totalSeconds / distanceMeters) * 1000;

// ---------------------------------------------------------------------------------------------
// Countdown and plan
// ---------------------------------------------------------------------------------------------

export interface Countdown {
  /** Days to the race; 0 on the day; negative once it is past. */
  readonly days: number;
  readonly weeks: number;
  readonly phase: "upcoming" | "today" | "past";
}

export function countdown(race: RaceGoal, today: IsoDate): Countdown {
  const days = daysBetween(today, race.day);
  return { days, weeks: days > 0 ? Math.floor(days / 7) : 0, phase: days > 0 ? "upcoming" : days === 0 ? "today" : "past" };
}

export interface PlanLeft {
  readonly workouts: number;
  readonly running: number;
  /** Time of the workouts whose duration is known. */
  readonly knownSeconds: number;
  /** Workouts with no declared duration: unknown, never counted as zero. */
  readonly unknownDuration: number;
}

/** What the training plan still holds between today and the race day, both included. */
export function planLeft(plan: readonly PlannedWorkout[], today: IsoDate, raceDay: IsoDate): PlanLeft {
  let workouts = 0;
  let running = 0;
  let knownSeconds = 0;
  let unknownDuration = 0;
  for (const w of plan) {
    if (w.day < today || w.day > raceDay) continue;
    workouts += 1;
    if (w.sport === "running") running += 1;
    if (w.durationSeconds === undefined) unknownDuration += 1;
    else knownSeconds += w.durationSeconds;
  }
  return { workouts, running, knownSeconds, unknownDuration };
}

/** «45:30», «1:05:00», «mm:ss» or «h:mm:ss» → seconds; anything else is `null`. */
export function parseClock(text: string): number | null {
  const parts = text.trim().split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const [a, b, c] = parts.map(Number) as [number, number, number | undefined];
  const [h, m, s] = parts.length === 3 ? [a, b, c ?? 0] : [0, a, b];
  if (s > 59 || (parts.length === 3 && m > 59)) return null;
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : null;
}
