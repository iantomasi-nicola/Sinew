import { isIsoDate, type IsoDate } from "./calendar";
import { daysOf, movingAverage, type AveragePoint } from "./checkin";
import { err, ok, type Result } from "./result";

/**
 * Daily check-in data besides the weight: resting heart rate, HRV, MEASURED sleep, water, soreness (DOMS) and the
 * simplified journal (mood, energy, stress, productivity, perceived sleep quality, one-line note).
 *
 * Rules that hold for the whole file:
 * - Every field is optional. A missing field is "not recorded", never zero (null is not 0).
 * - Each reading says where it comes from (`source`) and how it was obtained (`provenance`): a number typed by the user
 *   is `user`, a number received from a device or from intervals.icu is `measured`. The provenance follows from the
 *   source and cannot be chosen apart from it.
 * - A value typed by the user is NEVER overwritten by a remote source (`mergeWellness`); the remote value stays visible
 *   as an alternative.
 * - Sleep here is a duration RECEIVED from a device or typed. Sleep is never estimated (decision of the user).
 * - Nothing here interprets a number: no recovery score, no "good" or "bad" HRV or resting heart rate, no formula.
 *   Those belong to the scientific register. HRV is kept in the measure the source declares and is never converted.
 */

export type WellnessError =
  | "invalid-id"
  | "invalid-day"
  | "invalid-source"
  | "invalid-value"
  | "invalid-method"
  | "invalid-note"
  | "invalid-alternative"
  | "user-only-field"
  | "remote-not-remote"
  | "day-mismatch"
  | "hrv-method-required"
  | "invalid-window";

/** Who provided a reading: typed by the user, read from intervals.icu, or received from a device (for example a scale or a watch). */
export const WELLNESS_SOURCES = ["user", "intervals", "device"] as const;
export type WellnessSource = (typeof WELLNESS_SOURCES)[number];

export const WELLNESS_PROVENANCES = ["measured", "user"] as const;
export type WellnessProvenance = (typeof WELLNESS_PROVENANCES)[number];

/** `user` for what was typed, `measured` for what a device or intervals.icu sent. */
export function provenanceOf(source: WellnessSource): WellnessProvenance {
  return source === "user" ? "user" : "measured";
}

/**
 * The HRV measure as the source declares it. `unspecified` means the source did not say: the number is kept as it
 * arrived and is never converted between measures nor mixed with another measure in a series.
 */
export const HRV_METHODS = ["rmssd", "sdnn", "unspecified"] as const;
export type HrvMethod = (typeof HRV_METHODS)[number];

/** Closed scale of soreness (DOMS): whole numbers 0..10, 0 = no soreness, 10 = the most. One scale, chosen here and tested. */
export const DOMS_SCALE = Object.freeze({ min: 0, max: 10 });
/** Closed scale of the journal fields: whole numbers 1..5. */
export const JOURNAL_SCALE = Object.freeze({ min: 1, max: 5 });
export const MAX_WELLNESS_NOTE = 140;

/** Sanity bounds to refuse typos and corrupt data. They are not physiological thresholds and say nothing about health. */
export const WELLNESS_LIMITS = Object.freeze({
  restingHeartRate: Object.freeze({ min: 1, max: 300 }),
  hrv: Object.freeze({ min: 0.1, max: 1000 }),
  sleepMinutes: Object.freeze({ min: 1, max: 1440 }),
  waterMl: Object.freeze({ min: 0, max: 20000 }),
});

export const WELLNESS_FIELDS = ["restingHeartRate", "hrv", "sleepMinutes", "waterMl", "doms", "mood", "energy", "stress", "productivity", "sleepQuality"] as const;
export type WellnessField = (typeof WELLNESS_FIELDS)[number];

/** Fields only the user can give: how one feels is not measured by a device. */
const USER_ONLY: ReadonlySet<WellnessField> = new Set<WellnessField>(["doms", "mood", "energy", "stress", "productivity", "sleepQuality"]);
export function isUserOnlyField(field: WellnessField): boolean {
  return USER_ONLY.has(field);
}

/** The reading a remote source offered while the user's own value stays: shown next to it, never applied. */
export type WellnessAlternative = Readonly<{
  value: number;
  source: Exclude<WellnessSource, "user">;
  provenance: "measured";
  method?: HrvMethod;
}>;

export type WellnessReading = Readonly<{
  value: number;
  source: WellnessSource;
  provenance: WellnessProvenance;
  /** Only for `hrv`: the measure declared by the source. */
  method?: HrvMethod;
  /** Only on a value typed by the user, and only when a remote source gave a different one. */
  alternative?: WellnessAlternative;
}>;

export type WellnessReadingInput = Readonly<{
  value: number;
  source: WellnessSource;
  method?: HrvMethod;
  alternative?: Readonly<{ value: number; source: WellnessSource; method?: HrvMethod }>;
}>;

export type DailyWellness = Readonly<{
  /** The record id. One entry per day. */
  id: string;
  day: IsoDate;
  restingHeartRate?: WellnessReading;
  hrv?: WellnessReading;
  /** Sleep duration in minutes, received from a device or typed. */
  sleepMinutes?: WellnessReading;
  waterMl?: WellnessReading;
  doms?: WellnessReading;
  mood?: WellnessReading;
  energy?: WellnessReading;
  stress?: WellnessReading;
  productivity?: WellnessReading;
  /** How well the person felt they slept, 1..5. A feeling, not a measurement: it never replaces or corrects `sleepMinutes`. */
  sleepQuality?: WellnessReading;
  /** One sentence the user wrote. */
  note?: string;
}>;

export type DailyWellnessInput = Readonly<{
  id: string;
  day: IsoDate;
  restingHeartRate?: WellnessReadingInput;
  hrv?: WellnessReadingInput;
  sleepMinutes?: WellnessReadingInput;
  waterMl?: WellnessReadingInput;
  doms?: WellnessReadingInput;
  mood?: WellnessReadingInput;
  energy?: WellnessReadingInput;
  stress?: WellnessReadingInput;
  productivity?: WellnessReadingInput;
  sleepQuality?: WellnessReadingInput;
  note?: string;
}>;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSource(value: unknown): value is WellnessSource {
  return (WELLNESS_SOURCES as readonly unknown[]).includes(value);
}

function isMethod(value: unknown): value is HrvMethod {
  return (HRV_METHODS as readonly unknown[]).includes(value);
}

/** Whether a value is acceptable for the field (range and, where the scale is closed, whole numbers). */
export function isWellnessValue(field: WellnessField, value: unknown): value is number {
  if (!finite(value)) return false;
  switch (field) {
    case "restingHeartRate":
      return value >= WELLNESS_LIMITS.restingHeartRate.min && value <= WELLNESS_LIMITS.restingHeartRate.max;
    case "hrv":
      return value >= WELLNESS_LIMITS.hrv.min && value <= WELLNESS_LIMITS.hrv.max;
    case "sleepMinutes":
      return Number.isInteger(value) && value >= WELLNESS_LIMITS.sleepMinutes.min && value <= WELLNESS_LIMITS.sleepMinutes.max;
    case "waterMl":
      return value >= WELLNESS_LIMITS.waterMl.min && value <= WELLNESS_LIMITS.waterMl.max;
    case "doms":
      return Number.isInteger(value) && value >= DOMS_SCALE.min && value <= DOMS_SCALE.max;
    case "mood":
    case "energy":
    case "stress":
    case "productivity":
    case "sleepQuality":
      return Number.isInteger(value) && value >= JOURNAL_SCALE.min && value <= JOURNAL_SCALE.max;
  }
}

function makeAlternative(field: WellnessField, input: unknown): Result<WellnessAlternative, WellnessError> {
  if (typeof input !== "object" || input === null) return err("invalid-alternative");
  const a = input as { value?: unknown; source?: unknown; method?: unknown };
  if (!isSource(a.source) || a.source === "user") return err("invalid-alternative");
  if (!isWellnessValue(field, a.value)) return err("invalid-alternative");
  if (field === "hrv") {
    if (!isMethod(a.method)) return err("invalid-alternative");
    return ok(Object.freeze({ value: a.value, source: a.source, provenance: "measured" as const, method: a.method }));
  }
  if (a.method !== undefined) return err("invalid-alternative");
  return ok(Object.freeze({ value: a.value, source: a.source, provenance: "measured" as const }));
}

function makeReading(field: WellnessField, input: unknown): Result<WellnessReading, WellnessError> {
  if (typeof input !== "object" || input === null) return err("invalid-value");
  const r = input as { value?: unknown; source?: unknown; method?: unknown; alternative?: unknown };
  if (!isSource(r.source)) return err("invalid-source");
  if (isUserOnlyField(field) && r.source !== "user") return err("user-only-field");
  if (!isWellnessValue(field, r.value)) return err("invalid-value");
  let method: HrvMethod | undefined;
  if (field === "hrv") {
    if (!isMethod(r.method)) return err("invalid-method");
    method = r.method;
  } else if (r.method !== undefined) return err("invalid-method");
  let alternative: WellnessAlternative | undefined;
  if (r.alternative !== undefined) {
    if (r.source !== "user") return err("invalid-alternative");
    const made = makeAlternative(field, r.alternative);
    if (!made.ok) return made;
    alternative = made.value;
  }
  return ok(
    Object.freeze({
      value: r.value,
      source: r.source,
      provenance: provenanceOf(r.source),
      ...(method === undefined ? {} : { method }),
      ...(alternative === undefined ? {} : { alternative }),
    }),
  );
}

/** Creates the day's entry. Every field is optional; an invalid one refuses the whole entry with one error code. */
export function createDailyWellness(input: DailyWellnessInput): Result<DailyWellness, WellnessError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (input.note !== undefined && (typeof input.note !== "string" || input.note.length > MAX_WELLNESS_NOTE)) return err("invalid-note");
  const readings: { [F in WellnessField]?: WellnessReading } = {};
  for (const field of WELLNESS_FIELDS) {
    const given = input[field];
    if (given === undefined) continue;
    const made = makeReading(field, given);
    if (!made.ok) return made;
    readings[field] = made.value;
  }
  const note = input.note === undefined ? undefined : input.note.trim();
  return ok(
    Object.freeze({
      id: input.id,
      day: input.day,
      ...readings,
      ...(note === undefined || note === "" ? {} : { note }),
    }),
  );
}

// ---------------------------------------------------------------------------------------------- merge

function sameReading(a: WellnessReading, b: WellnessReading): boolean {
  return a.value === b.value && a.method === b.method;
}

/** Applies the merge rule to one field. `kept` is the stored reading, `incoming` what a remote source brought. */
function mergeField(kept: WellnessReading | undefined, incoming: WellnessReading | undefined): WellnessReading | undefined {
  if (incoming === undefined) return kept;
  const fresh: WellnessReading = Object.freeze({
    value: incoming.value,
    source: incoming.source,
    provenance: incoming.provenance,
    ...(incoming.method === undefined ? {} : { method: incoming.method }),
  });
  if (kept === undefined || kept.source !== "user") return fresh;
  if (sameReading(kept, incoming)) {
    return Object.freeze({ value: kept.value, source: kept.source, provenance: kept.provenance, ...(kept.method === undefined ? {} : { method: kept.method }) });
  }
  const alternative: WellnessAlternative = Object.freeze({
    value: incoming.value,
    source: incoming.source as Exclude<WellnessSource, "user">,
    provenance: "measured" as const,
    ...(incoming.method === undefined ? {} : { method: incoming.method }),
  });
  return Object.freeze({ ...kept, alternative });
}

/**
 * Merges what a remote source (intervals.icu, a device) brought into the entry already stored for the same day.
 *
 * The rule, per field:
 * 1. Nothing stored, remote value present: the remote value is taken (with its source, provenance and HRV measure).
 * 2. A value stored from a remote source: the newer remote value replaces it.
 * 3. A value typed by the user is NEVER overwritten. If the remote one differs (a different number, or for HRV a
 *    different measure) it is kept next to it as `alternative`; if it is the same, there is nothing to show and the
 *    old alternative goes away. HRV values of different measures are never compared or converted.
 * 4. Remote field absent: the stored one is kept as it is, alternative included.
 * 5. The note and the journal fields belong to the user and are never touched.
 *
 * Merging the same remote entry again changes nothing (idempotent). `remoteEntry` must hold only remote readings.
 */
export function mergeWellness(userEntry: DailyWellness, remoteEntry: DailyWellness): Result<DailyWellness, WellnessError> {
  if (userEntry.day !== remoteEntry.day) return err("day-mismatch");
  const merged: { [F in WellnessField]?: WellnessReading } = {};
  for (const field of WELLNESS_FIELDS) {
    const incoming = remoteEntry[field];
    if (incoming !== undefined && (incoming.source === "user" || isUserOnlyField(field))) return err("remote-not-remote");
    const value = mergeField(userEntry[field], incoming);
    if (value !== undefined) merged[field] = value;
  }
  return ok(
    Object.freeze({
      id: userEntry.id,
      day: userEntry.day,
      ...merged,
      ...(userEntry.note === undefined ? {} : { note: userEntry.note }),
    }),
  );
}

// ---------------------------------------------------------------------------------------------- series

export type WellnessPoint = Readonly<{
  day: IsoDate;
  /** `null` when nothing was recorded that day (or, for HRV, when it was recorded with another measure). */
  value: number | null;
  source: WellnessSource | null;
}>;

export type WellnessSeriesOptions = Readonly<{
  /** Required for `hrv`: the series holds one measure only, because measures are never converted nor mixed. */
  hrvMethod?: HrvMethod;
}>;

/**
 * One point per day from `from` to `to`, in order. With several entries on the same day the LAST one in input order wins.
 * A day without the field is `null`, never 0.
 */
export function wellnessSeries(
  entries: readonly DailyWellness[],
  field: WellnessField,
  from: IsoDate,
  to: IsoDate,
  options: WellnessSeriesOptions = {},
): Result<readonly WellnessPoint[], WellnessError> {
  if (!isIsoDate(from) || !isIsoDate(to)) return err("invalid-day");
  if (field === "hrv" && !isMethod(options.hrvMethod)) return err("hrv-method-required");
  const days = daysOf(from, to);
  if (!days.ok) return err(days.error === "invalid-day" ? "invalid-day" : "invalid-window");
  const byDay = new Map<IsoDate, DailyWellness>();
  for (const entry of entries) byDay.set(entry.day, entry);
  return ok(
    days.value.map((day) => {
      const reading = byDay.get(day)?.[field];
      if (reading === undefined || (field === "hrv" && reading.method !== options.hrvMethod)) return Object.freeze({ day, value: null, source: null });
      return Object.freeze({ day, value: reading.value, source: reading.source });
    }),
  );
}

/**
 * Trailing mean over `windowDays` days of a field, reusing the moving average of the check-in (days without data are
 * skipped, `coverage` says how many days of the window had data). Returns exactly what `movingAverage` returns.
 */
export function wellnessAverage(
  entries: readonly DailyWellness[],
  field: WellnessField,
  from: IsoDate,
  to: IsoDate,
  windowDays: number,
  options: WellnessSeriesOptions = {},
): Result<readonly AveragePoint[], WellnessError> {
  const series = wellnessSeries(entries, field, from, to, options);
  if (!series.ok) return series;
  const averaged = movingAverage(
    series.value.map((p) => ({ day: p.day, weightKg: p.value })),
    windowDays,
  );
  return averaged.ok ? averaged : err("invalid-window");
}
