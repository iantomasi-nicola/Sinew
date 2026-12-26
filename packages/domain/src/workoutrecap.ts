import { createActivity, type Activity } from "./activities";
import { isIsoDate, type IsoDate } from "./calendar";
import { createWorkoutSession, type SessionSet, type WorkoutSession } from "./liveworkout";
import type { Provenance } from "./provenance";
import { bestBySubject, suggestRecords, type Dismissed, type PersonalRecord, type RecordSuggestion, type RecordKind, type RecordUnit, type SessionResult } from "./records";
import { err, ok, type Result } from "./result";
import { formatDecimal } from "./scalemeasurement";

/**
 * Data models and short texts for sharing: the recap of a workout done (story card or PDF) and "Share my profile".
 * Pure data: colours, background, fonts, drawing and PDF belong to the UI; every word comes from labels passed by the
 * caller (no language is hard-wired here). Nothing is estimated: a number is either recorded by the user or the
 * source, or plain arithmetic over recorded numbers, and a missing one is absent (never 0).
 *
 * Privacy: the model holds ONLY what the user ticked in `include` (nothing by default), and never an internal id,
 * a free note or a key. A ticked section whose data does not exist is left out, not shown empty.
 */
export type RecapError =
  | "invalid-source"
  | "invalid-session"
  | "invalid-activity"
  | "invalid-day"
  | "missing-day"
  | "invalid-selection"
  | "invalid-records"
  | "invalid-text"
  | "invalid-profile"
  | "invalid-decimals"
  | "invalid-separator"
  | "invalid-value";

export type DecimalSeparator = "," | ".";

/** How numbers are written: digits after the separator (0..3) and the separator itself. */
export type NumberStyle = Readonly<{ decimals: number; decimalSeparator: DecimalSeparator }>;

const MAX_TITLE = 80;
const MAX_NAME = 60;
const MAX_SPORTS = 10;
const MIN_PACE_METERS = 100;
const MAX_AGE_YEARS = 120;
const MIN_HEIGHT_CM = 50;
const MAX_HEIGHT_CM = 250;
const MAX_PROFILE_WEIGHT_KG = 500;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Floor of a non-negative number, without Math. */
function floorPos(x: number): number {
  return x - (x % 1);
}

function wholeSeconds(seconds: number): number {
  return floorPos(seconds + 0.5);
}

/** `h:mm:ss`, or `m:ss` under one hour, rounded to the second. */
function clock(seconds: number): string {
  const s = wholeSeconds(seconds);
  const h = floorPos(s / 3600);
  const m = floorPos((s - h * 3600) / 60);
  const sec = s - h * 3600 - m * 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${String(h)}:${two(m)}:${two(sec)}` : `${String(m)}:${two(sec)}`;
}

/** One line of text for a card: whitespace collapsed, capped by characters; `null` when nothing is left. */
function cleanText(raw: string | undefined, max: number): string | null {
  if (raw === undefined) return null;
  const collapsed = raw.replace(/\s+/gu, " ").trim();
  if (collapsed === "") return null;
  return [...collapsed].slice(0, max).join("").trim();
}

function number(value: number, style: NumberStyle): Result<string, RecapError> {
  const r = formatDecimal(value, style.decimals, style.decimalSeparator);
  return r.ok ? r : err(r.error === "invalid-decimals" || r.error === "invalid-separator" ? r.error : "invalid-value");
}

/** Whole numbers stay whole (reps, bpm); anything else uses the chosen digits. */
function amount(value: number, style: NumberStyle): Result<string, RecapError> {
  return number(value, Number.isInteger(value) ? { ...style, decimals: 0 } : style);
}

function checkStyle(style: NumberStyle): RecapError | null {
  const r = formatDecimal(0, style.decimals, style.decimalSeparator);
  return r.ok ? null : r.error === "invalid-decimals" || r.error === "invalid-separator" ? r.error : "invalid-value";
}

// ---------------------------------------------------------------------------------------------
// Workout recap
// ---------------------------------------------------------------------------------------------

/** The blocks of the card, in the order they are listed. The user ticks which ones to show. */
export const RECAP_SECTIONS = ["title", "date", "duration", "sets", "volume", "distance", "pace", "heartRate", "elevation", "records"] as const;
export type RecapSection = (typeof RECAP_SECTIONS)[number];

/** What was done: the saved live session, the activity recorded by a source, or both (the same workout). */
export type RecapSource = Readonly<{ session?: WorkoutSession; activity?: Activity }>;

export type RecapOptions = Readonly<
  NumberStyle & {
    /** Sections to show. Nothing is shown unless listed. */
    include: readonly RecapSection[];
    /** The day of the workout; required when there is no activity (a session has instants, not a calendar day). */
    day?: IsoDate;
    /** Records so far, to find the ones this session beat. Read only. */
    records?: readonly PersonalRecord[];
    /** Suggestion keys the user already refused (see `suggestionKey`). */
    dismissed?: ReadonlySet<string>;
  }
>;

export type RecapDuration = Readonly<{
  /** Training time without pauses; absent when the source records only one duration. */
  activeSeconds: number | null;
  totalSeconds: number;
  pausedSeconds: number | null;
  activeText: string | null;
  totalText: string;
  pausedText: string | null;
}>;

export type RecapSets = Readonly<{ done: number; skipped: number; partial: number; notDone: number; total: number }>;

export type RecapVolume = Readonly<{
  /** Sum of kg x reps over the sets that have both recorded. */
  kg: number;
  text: string;
  countedSets: number;
  /** Done or partial strength sets without a recorded load (bodyweight, or not entered): not counted, not zero. */
  uncountedSets: number;
}>;

export type RecapRecord = Readonly<{
  subject: string;
  kind: RecordKind;
  unit: RecordUnit;
  value: number;
  text: string;
  previousBest: number;
  previousText: string;
  improvement: number;
  improvementText: string;
}>;

export type WorkoutRecapModel = Readonly<{
  /** Requested sections that have data, in `RECAP_SECTIONS` order. Exactly the keys present below. */
  visibleSections: readonly RecapSection[];
  title?: string;
  day?: IsoDate;
  duration?: RecapDuration;
  sets?: RecapSets;
  volume?: RecapVolume;
  distance?: Readonly<{ meters: number; kmText: string }>;
  /** Total time over distance of the activity: arithmetic over two recorded numbers, no physiological formula. */
  pace?: Readonly<{ secondsPerKm: number; text: string; provenance: Extract<Provenance, "derived"> }>;
  heartRate?: Readonly<{ avgBpm: number; text: string; provenance: Extract<Provenance, "measured"> }>;
  elevation?: Readonly<{ gainMeters: number; text: string }>;
  records?: readonly RecapRecord[];
}>;

function volumeOf(sets: readonly SessionSet[], style: NumberStyle): Result<RecapVolume | null, RecapError> {
  let kg = 0;
  let counted = 0;
  let uncounted = 0;
  for (const s of sets) {
    if ((s.outcome !== "done" && s.outcome !== "partial") || s.phase.kind !== "set") continue;
    const reps = s.result?.reps;
    const load = s.result?.loadKg;
    if (reps !== undefined && load !== undefined && reps > 0 && load > 0) {
      kg += reps * load;
      counted += 1;
    } else {
      uncounted += 1;
    }
  }
  if (counted === 0) return ok(null);
  const text = number(kg, style);
  if (!text.ok) return text;
  return ok({ kg, text: text.value, countedSets: counted, uncountedSets: uncounted });
}

/** What the session did that a record can describe: a loaded set -> load, a free set -> reps, a hold -> seconds. */
function resultsOf(sets: readonly SessionSet[], day: IsoDate): readonly SessionResult[] {
  const out: SessionResult[] = [];
  for (const s of sets) {
    const subject = cleanText(s.phase.label, MAX_TITLE);
    if (s.outcome !== "done" || subject === null) continue;
    const r = s.result;
    if (r === undefined) continue;
    if (s.phase.kind === "hold") {
      if (r.seconds !== undefined && r.seconds > 0) out.push({ subject, kind: "longest-hold", value: r.seconds, unit: "s", day });
    } else if (s.phase.kind === "set") {
      if (r.loadKg !== undefined && r.loadKg > 0) out.push({ subject, kind: "max-load", value: r.loadKg, unit: "kg", day });
      else if (r.reps !== undefined && r.reps > 0) out.push({ subject, kind: "max-reps", value: r.reps, unit: "reps", day });
    }
  }
  return out;
}

/**
 * The records the finished sessions beat: the best result per subject and kind across ALL the sessions given, compared with `existing`
 * (only read, never written). Each suggestion carries the session it came from. A refused value is not proposed again.
 */
export function sessionRecordSuggestions(
  sessions: readonly Readonly<{ session: WorkoutSession; day: IsoDate }>[],
  existing: readonly PersonalRecord[],
  dismissed?: Dismissed,
): Result<readonly RecordSuggestion[], RecapError> {
  const results = sessions.flatMap(({ session, day }) => resultsOf(session.sets, day).map((r): SessionResult => ({ ...r, activityId: session.id })));
  const found = suggestRecords(existing, results, dismissed);
  return found.ok ? ok(found.value) : err("invalid-records");
}

function recordsOf(session: WorkoutSession, day: IsoDate, options: RecapOptions): Result<readonly RecapRecord[], RecapError> {
  const found = suggestRecords(options.records ?? [], resultsOf(session.sets, day), options.dismissed);
  if (!found.ok) return err("invalid-records");
  const out: RecapRecord[] = [];
  for (const s of found.value) {
    // A first result is a reference to beat, not a record to announce.
    if (s.firstResult || s.previousBest === null || s.improvement === null) continue;
    const value = amount(s.record.value, options);
    const previous = amount(s.previousBest, options);
    const gain = amount(s.improvement, options);
    if (!value.ok) return value;
    if (!previous.ok) return previous;
    if (!gain.ok) return gain;
    out.push(Object.freeze({
      subject: s.record.subject,
      kind: s.record.kind,
      unit: s.record.unit,
      value: s.record.value,
      text: value.value,
      previousBest: s.previousBest,
      previousText: previous.value,
      improvement: s.improvement,
      improvementText: gain.value,
    }));
  }
  return ok(Object.freeze(out));
}

function selection(include: readonly string[], all: readonly string[]): boolean {
  return include.every((k) => all.includes(k));
}

/**
 * The data of a recap card. Only the sections in `options.include` that have data are present. Same input, same
 * output; the inputs are never changed.
 */
export function workoutRecapModel(source: RecapSource, options: RecapOptions): Result<WorkoutRecapModel, RecapError> {
  if (source.session === undefined && source.activity === undefined) return err("invalid-source");
  if (!selection(options.include, RECAP_SECTIONS)) return err("invalid-selection");
  const styleError = checkStyle(options);
  if (styleError !== null) return err(styleError);
  let session: WorkoutSession | undefined;
  if (source.session !== undefined) {
    const checked = createWorkoutSession(source.session);
    if (!checked.ok) return err("invalid-session");
    session = checked.value;
  }
  let activity: Activity | undefined;
  if (source.activity !== undefined) {
    const checked = createActivity(source.activity);
    if (!checked.ok) return err("invalid-activity");
    activity = checked.value;
  }
  const day = options.day ?? activity?.day;
  if (day === undefined) return err("missing-day");
  if (!isIsoDate(day)) return err("invalid-day");

  const want = (section: RecapSection): boolean => options.include.includes(section);
  const visible: RecapSection[] = [];
  const model: { -readonly [K in keyof WorkoutRecapModel]: WorkoutRecapModel[K] } = { visibleSections: visible };
  const show = (section: RecapSection): void => {
    visible.push(section);
  };

  if (want("title")) {
    const title = cleanText(session?.title ?? activity?.sport, MAX_TITLE);
    if (title !== null) {
      model.title = title;
      show("title");
    }
  }
  if (want("date")) {
    model.day = day;
    show("date");
  }
  if (want("duration")) {
    const total = session?.totalSeconds ?? activity?.durationSeconds;
    if (total !== undefined) {
      const active = session?.activeSeconds ?? null;
      const paused = session?.pausedSeconds ?? null;
      model.duration = Object.freeze({
        activeSeconds: active,
        totalSeconds: total,
        pausedSeconds: paused,
        activeText: active === null ? null : clock(active),
        totalText: clock(total),
        pausedText: paused === null ? null : clock(paused),
      });
      show("duration");
    }
  }
  if (want("sets") && session !== undefined) {
    const c = session.counts;
    model.sets = Object.freeze({ done: c.done, skipped: c.skipped, partial: c.partial, notDone: c.notDone, total: c.done + c.skipped + c.partial + c.notDone });
    show("sets");
  }
  if (want("volume") && session !== undefined) {
    const volume = volumeOf(session.sets, options);
    if (!volume.ok) return volume;
    if (volume.value !== null) {
      model.volume = Object.freeze(volume.value);
      show("volume");
    }
  }
  if (want("distance") && activity?.distanceMeters !== undefined && activity.distanceMeters > 0) {
    const km = number(activity.distanceMeters / 1000, options);
    if (!km.ok) return km;
    model.distance = Object.freeze({ meters: activity.distanceMeters, kmText: km.value });
    show("distance");
  }
  if (want("pace") && activity?.distanceMeters !== undefined && activity.distanceMeters >= MIN_PACE_METERS) {
    const secondsPerKm = activity.durationSeconds / (activity.distanceMeters / 1000);
    model.pace = Object.freeze({ secondsPerKm, text: clock(secondsPerKm), provenance: "derived" });
    show("pace");
  }
  if (want("heartRate") && activity?.avgHeartRate !== undefined) {
    const bpm = number(activity.avgHeartRate, { ...options, decimals: 0 });
    if (!bpm.ok) return bpm;
    model.heartRate = Object.freeze({ avgBpm: activity.avgHeartRate, text: bpm.value, provenance: "measured" });
    show("heartRate");
  }
  if (want("elevation") && activity?.elevationGainMeters !== undefined && activity.elevationGainMeters > 0) {
    const gain = number(activity.elevationGainMeters, { ...options, decimals: 0 });
    if (!gain.ok) return gain;
    model.elevation = Object.freeze({ gainMeters: activity.elevationGainMeters, text: gain.value });
    show("elevation");
  }
  if (want("records") && session !== undefined) {
    const records = recordsOf(session, day, options);
    if (!records.ok) return records;
    if (records.value.length > 0) {
      model.records = records.value;
      show("records");
    }
  }
  // Canonical order, whatever the order the user ticked them in.
  model.visibleSections = Object.freeze(RECAP_SECTIONS.filter((s) => visible.includes(s)));
  return ok(Object.freeze(model));
}

/** Words for the text, supplied by the UI in the user's language. */
export type RecapLabels = Readonly<{
  activeTime: string;
  totalTime: string;
  pausedTime: string;
  sets: string;
  skippedSets: string;
  partialSets: string;
  volume: string;
  distance: string;
  pace: string;
  heartRate: string;
  elevation: string;
  records: string;
  kgUnit: string;
  kmUnit: string;
  paceUnit: string;
  bpmUnit: string;
  metersUnit: string;
  recordUnits: Readonly<Record<RecordUnit, string>>;
}>;

function labelsValid(labels: object): boolean {
  return Object.values(labels).every((v) => (typeof v === "string" ? true : typeof v === "object" && v !== null && labelsValid(v)));
}

/** Compact multi-line text for a chat app, from the model alone: whatever is not in the model is not in the text. */
export function workoutRecapText(model: WorkoutRecapModel, labels: RecapLabels): Result<string, RecapError> {
  if (!labelsValid(labels)) return err("invalid-text");
  const lines: string[] = [];
  const head = [model.title, model.day].filter((p): p is string => p !== undefined);
  if (head.length > 0) lines.push(head.join(" · "));
  const d = model.duration;
  if (d !== undefined) {
    lines.push(`${d.activeText === null ? labels.totalTime : labels.activeTime}: ${d.activeText ?? d.totalText}`);
    if (d.pausedSeconds !== null && d.pausedSeconds > 0 && d.pausedText !== null) lines.push(`${labels.pausedTime}: ${d.pausedText}`);
  }
  const s = model.sets;
  if (s !== undefined) {
    lines.push(`${labels.sets}: ${String(s.done)}/${String(s.total)}`);
    if (s.skipped > 0) lines.push(`${labels.skippedSets}: ${String(s.skipped)}`);
    if (s.partial > 0) lines.push(`${labels.partialSets}: ${String(s.partial)}`);
  }
  if (model.volume !== undefined) lines.push(`${labels.volume}: ${model.volume.text} ${labels.kgUnit}`);
  if (model.distance !== undefined) lines.push(`${labels.distance}: ${model.distance.kmText} ${labels.kmUnit}`);
  if (model.pace !== undefined) lines.push(`${labels.pace}: ${model.pace.text} ${labels.paceUnit}`);
  if (model.heartRate !== undefined) lines.push(`${labels.heartRate}: ${model.heartRate.text} ${labels.bpmUnit}`);
  if (model.elevation !== undefined) lines.push(`${labels.elevation}: ${model.elevation.text} ${labels.metersUnit}`);
  if (model.records !== undefined) {
    lines.push(`${labels.records}:`);
    for (const r of model.records) lines.push(`- ${r.subject}: ${r.text} ${labels.recordUnits[r.unit]}`);
  }
  return ok(lines.join("\n"));
}

// ---------------------------------------------------------------------------------------------
// Share my profile
// ---------------------------------------------------------------------------------------------

/** The fields of the profile card, in the order they are listed. The user ticks which ones to share. */
export const PROFILE_FIELDS = ["name", "age", "height", "weight", "sports", "bodyweightBests", "weightedBests"] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];

/** What the user typed into the profile. Every field is optional and nothing is derived or estimated from it. */
export type ShareProfile = Readonly<{
  firstName?: string | undefined;
  lastName?: string | undefined;
  ageYears?: number | undefined;
  heightCm?: number | undefined;
  weightKg?: number | undefined;
  sports?: readonly string[] | undefined;
}>;

export type ProfileShareOptions = Readonly<
  NumberStyle & {
    /** Fields to share. Nothing is shared unless listed. */
    include: readonly ProfileField[];
    /** Only these exercises appear in the bests (compared ignoring case); absent = every exercise of the ticked fields. */
    subjects?: readonly string[];
  }
>;

export type ProfileBest = Readonly<{ subject: string; value: number; unit: RecordUnit; text: string }>;

export type ProfileShareModel = Readonly<{
  /** Requested fields that have data, in `PROFILE_FIELDS` order. Exactly the keys present below. */
  visibleFields: readonly ProfileField[];
  name?: string;
  age?: Readonly<{ years: number; text: string }>;
  height?: Readonly<{ cm: number; text: string }>;
  weight?: Readonly<{ kg: number; text: string }>;
  sports?: readonly string[];
  /** Best repetitions without added load, one per exercise, from the user's measured records (`max-reps`). */
  bodyweightBests?: readonly ProfileBest[];
  /** Best added load per exercise, from the user's measured records (`max-load`). */
  weightedBests?: readonly ProfileBest[];
}>;

function bestsOf(bests: readonly PersonalRecord[], kind: RecordKind, subjects: ReadonlySet<string> | null, style: NumberStyle): Result<readonly ProfileBest[], RecapError> {
  const out: ProfileBest[] = [];
  for (const group of bestBySubject(bests)) {
    if (group.kind !== kind) continue;
    if (subjects !== null && !subjects.has(group.subject.trim().toLowerCase())) continue;
    const subject = cleanText(group.subject, MAX_TITLE);
    if (subject === null) continue;
    const text = amount(group.current.value, style);
    if (!text.ok) return text;
    out.push(Object.freeze({ subject, value: group.current.value, unit: group.current.unit, text: text.value }));
  }
  return ok(Object.freeze(out));
}

/**
 * The data of the profile card. Only the ticked fields that the user has filled in are present; the bests come from
 * records the user accepted (`PersonalRecord`), never from an estimate. A ticked field with an impossible value is
 * an error (the card would be wrong), an unticked one is never looked at.
 */
export function profileShareModel(profile: ShareProfile, bests: readonly PersonalRecord[], options: ProfileShareOptions): Result<ProfileShareModel, RecapError> {
  if (!selection(options.include, PROFILE_FIELDS)) return err("invalid-selection");
  const styleError = checkStyle(options);
  if (styleError !== null) return err(styleError);
  const want = (field: ProfileField): boolean => options.include.includes(field);
  const visible: ProfileField[] = [];
  const model: { -readonly [K in keyof ProfileShareModel]: ProfileShareModel[K] } = { visibleFields: visible };

  if (want("name")) {
    for (const part of [profile.firstName, profile.lastName]) if (part !== undefined && typeof part !== "string") return err("invalid-profile");
    const name = [cleanText(profile.firstName, MAX_NAME), cleanText(profile.lastName, MAX_NAME)].filter((p): p is string => p !== null).join(" ");
    if (name !== "") {
      model.name = name;
      visible.push("name");
    }
  }
  if (want("age") && profile.ageYears !== undefined) {
    if (!Number.isInteger(profile.ageYears) || profile.ageYears < 0 || profile.ageYears > MAX_AGE_YEARS) return err("invalid-profile");
    model.age = Object.freeze({ years: profile.ageYears, text: String(profile.ageYears) });
    visible.push("age");
  }
  if (want("height") && profile.heightCm !== undefined) {
    if (!finite(profile.heightCm) || profile.heightCm < MIN_HEIGHT_CM || profile.heightCm > MAX_HEIGHT_CM) return err("invalid-profile");
    const text = amount(profile.heightCm, options);
    if (!text.ok) return text;
    model.height = Object.freeze({ cm: profile.heightCm, text: text.value });
    visible.push("height");
  }
  if (want("weight") && profile.weightKg !== undefined) {
    if (!finite(profile.weightKg) || !(profile.weightKg > 0) || profile.weightKg > MAX_PROFILE_WEIGHT_KG) return err("invalid-profile");
    const text = number(profile.weightKg, options);
    if (!text.ok) return text;
    model.weight = Object.freeze({ kg: profile.weightKg, text: text.value });
    visible.push("weight");
  }
  if (want("sports") && profile.sports !== undefined) {
    const seen = new Set<string>();
    const sports: string[] = [];
    for (const raw of profile.sports) {
      if (typeof raw !== "string") return err("invalid-profile");
      const sport = cleanText(raw, MAX_NAME);
      if (sport === null || seen.has(sport.toLowerCase()) || sports.length >= MAX_SPORTS) continue;
      seen.add(sport.toLowerCase());
      sports.push(sport);
    }
    if (sports.length > 0) {
      model.sports = Object.freeze(sports);
      visible.push("sports");
    }
  }
  const subjects = options.subjects === undefined ? null : new Set(options.subjects.map((s) => s.trim().toLowerCase()));
  if (want("bodyweightBests")) {
    const list = bestsOf(bests, "max-reps", subjects, options);
    if (!list.ok) return list;
    if (list.value.length > 0) {
      model.bodyweightBests = list.value;
      visible.push("bodyweightBests");
    }
  }
  if (want("weightedBests")) {
    const list = bestsOf(bests, "max-load", subjects, options);
    if (!list.ok) return list;
    if (list.value.length > 0) {
      model.weightedBests = list.value;
      visible.push("weightedBests");
    }
  }
  model.visibleFields = Object.freeze(PROFILE_FIELDS.filter((f) => visible.includes(f)));
  return ok(Object.freeze(model));
}

export type ProfileLabels = Readonly<{
  title: string;
  age: string;
  height: string;
  weight: string;
  sports: string;
  bodyweightBests: string;
  weightedBests: string;
  ageUnit: string;
  heightUnit: string;
  weightUnit: string;
  recordUnits: Readonly<Record<RecordUnit, string>>;
}>;

/** Compact multi-line text for a chat app, from the model alone. */
export function profileShareText(model: ProfileShareModel, labels: ProfileLabels): Result<string, RecapError> {
  if (!labelsValid(labels)) return err("invalid-text");
  const lines = [labels.title];
  if (model.name !== undefined) lines.push(model.name);
  if (model.age !== undefined) lines.push(`${labels.age}: ${model.age.text} ${labels.ageUnit}`);
  if (model.height !== undefined) lines.push(`${labels.height}: ${model.height.text} ${labels.heightUnit}`);
  if (model.weight !== undefined) lines.push(`${labels.weight}: ${model.weight.text} ${labels.weightUnit}`);
  if (model.sports !== undefined) lines.push(`${labels.sports}: ${model.sports.join(", ")}`);
  for (const [heading, list] of [[labels.bodyweightBests, model.bodyweightBests], [labels.weightedBests, model.weightedBests]] as const) {
    if (list === undefined) continue;
    lines.push(`${heading}:`);
    for (const b of list) lines.push(`- ${b.subject}: ${b.text} ${labels.recordUnits[b.unit]}`);
  }
  return ok(lines.join("\n"));
}
