import { createActivity, type Activity, type ActivityError, type ActivityInput } from "./activities";
import { isIsoDate, type IsoDate } from "./calendar";
import { createWeighIn, type WeighIn } from "./checkin";
import { err, ok, type Result } from "./result";
import { parseScript, printScript, SCRIPT_LIMITS, workoutDuration, type IntensityTarget, type IntervalDuration, type IntervalStep, type Step, type Workout } from "./script";
import type { PlannedWorkout, RemoteWorkout } from "./trainingplan";
import { createDailyWellness, isWellnessValue, mergeWellness, type DailyWellness, type WellnessReadingInput } from "./wellness";

/**
 * intervals.icu, READ side, as pure conversions. The payloads arrive already parsed and shape-checked by the data
 * layer (Zod); here they become domain values. Nothing here touches the network, the clock or storage, and nothing
 * here is a physiological formula: zones, thresholds and energy stay the user's data or the science package's job.
 *
 * What cannot be translated with certainty is never guessed: it is reported in `untranslated` with a reason, and a
 * workout description that is not certainly our language stays as the original text (an opaque script).
 *
 * Writing back is only ever a request BODY built by `buildIcuUpdate`; sending it is the caller's job, after the user
 * pressed "Send to intervals.icu" and confirmed.
 *
 * Field names of the `Icu*` input types are the wire names of the intervals.icu API (`/athlete/{id}/events`,
 * `/athlete/{id}/activities`, `/athlete/{id}/wellness`), as the old app used them.
 */

// ---------------------------------------------------------------------------------------------- input payloads

/** A calendar event. Only `category === "WORKOUT"` is a planned workout. */
export type IcuEvent = Readonly<{
  id: string;
  category: string;
  /** `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM[:SS]`, local time of the athlete. */
  start_date_local: string;
  type?: string;
  name?: string;
  /** The workout text in the intervals.icu syntax. */
  description?: string;
  /** Seconds. */
  moving_time?: number;
}>;

/** A completed activity. */
export type IcuActivity = Readonly<{
  id: string;
  start_date_local: string;
  type?: string;
  name?: string;
  /** Seconds. */
  moving_time?: number;
  /** Seconds. */
  elapsed_time?: number;
  /** Metres. */
  distance?: number;
  /** Metres. */
  total_elevation_gain?: number;
  average_heartrate?: number;
  /** kcal, as the recording device or service reported them. */
  calories?: number;
  /** Where intervals.icu got it from (a device service, a manual entry...). */
  source?: string;
  /** The id given by the uploader: Sinew's own uploads carry the local session id here. */
  external_id?: string;
  /** The planned event this activity was paired with on intervals.icu. */
  paired_event_id?: string;
}>;

/** One wellness day; `id` is the day (`YYYY-MM-DD`). */
export type IcuWellness = Readonly<{
  id: string;
  weight?: number;
  bodyFat?: number;
  steps?: number;
  restingHR?: number;
  hrv?: number;
  sleepSecs?: number;
}>;

export type IcuPayload = Readonly<{
  events: readonly IcuEvent[];
  activities: readonly IcuActivity[];
  wellness: readonly IcuWellness[];
}>;

// ---------------------------------------------------------------------------------------------- output types

export type IcuItemKind = "event" | "activity" | "wellness";

export type IcuUntranslatedReason =
  /** The event is not a planned workout (race, note, ...). */
  | "not-a-workout"
  | "invalid-date"
  | "no-sport"
  /** The sport is kept as the intervals.icu type, because no mapping is certain. */
  | "sport-unmapped"
  /** No name: the title falls back to the intervals.icu type. */
  | "no-title"
  /** The description is not certainly our language: kept as the original text. */
  | "script-opaque"
  | "no-duration"
  /** A field failed validation and was left out; the rest of the item was kept. */
  | "field-dropped"
  /** The activity is Sinew's own upload coming back: counting it would count the session twice. */
  | "echo-of-local-session"
  | "duplicate"
  | "weight-import-off"
  /** A weigh-in typed in the check-in or read from the scale already exists that day: the check-in wins. */
  | "weight-kept-local"
  | "invalid-weight"
  /** Body fat from intervals.icu has no reliable provenance (SNW-203): not imported. */
  | "body-fat-not-imported"
  /** Zero steps cannot be told apart from "the device sent nothing". */
  | "zero-steps"
  | "invalid-steps"
  /** 0 resting heart rate, HRV or sleep cannot be told apart from "the device sent nothing": not recorded. */
  | "zero-wellness"
  /** A resting heart rate, HRV or sleep value outside what a reading can be: left out, the rest of the day kept. */
  | "invalid-wellness"
  /** The user typed this value: it stays, and the one from intervals.icu is kept next to it as an alternative. */
  | "wellness-kept-local"
  /** A domain factory refused the converted item. */
  | "rejected";

export type IcuUntranslated = Readonly<{ kind: IcuItemKind; icuId: string; reason: IcuUntranslatedReason; detail: string }>;

/**
 * The daily step total of the device, as intervals.icu got it. It covers the WHOLE day, so it includes the steps taken
 * during recorded activities: anything that derives everyday movement from it must take those out (a science choice,
 * not made here), or the same steps would count as activity and as everyday movement.
 */
export type DailySteps = Readonly<{
  id: string;
  day: IsoDate;
  steps: number;
  source: "intervals";
  provenance: "measured";
  scope: "whole-day";
}>;

export type DailyStepsError = "invalid-id" | "invalid-day" | "invalid-steps";

/** The steps of a whole day as recorded. Zero is «not recorded» (a watch left at home), so it is refused, never stored as 0. */
export function createDailySteps(input: Pick<DailySteps, "id" | "day" | "steps">): Result<DailySteps, DailyStepsError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!Number.isSafeInteger(input.steps) || input.steps < 1 || input.steps > 200_000) return err("invalid-steps");
  return ok(Object.freeze({ id: input.id, day: input.day, steps: input.steps, source: "intervals" as const, provenance: "measured" as const, scope: "whole-day" as const }));
}

export type IcuActivityImport = Readonly<{
  activity: Activity;
  /** intervals.icu id of the planned event this activity fulfilled, when intervals.icu paired them. */
  pairedEventId?: string;
  /** The uploader recorded by intervals.icu, kept as given (e.g. a device service or a manual entry). */
  origin?: string;
}>;

export type IcuImportOptions = Readonly<{
  /** Turns a stable key (see `icuKey`) into a record id. Same key, same id: importing twice changes nothing. */
  idOf: (key: string) => string;
  /** Weight import is off by default in the product (SNW-202): the caller passes the user's choice. */
  importWeight: boolean;
  /** Ids of local sessions already uploaded to intervals.icu (their `external_id` there). */
  ownExternalIds: ReadonlySet<string>;
  /** Weigh-ins already recorded: on a day that has one from the check-in or the scale, intervals.icu does not add another. */
  weighIns: readonly WeighIn[];
  /** Daily wellness already stored (any source): what intervals.icu brings is merged into it, a typed value is never overwritten. */
  storedWellness?: readonly DailyWellness[];
}>;

export type IcuImport = Readonly<{
  /** Ready for `mergeRemote`, which never overwrites a local change waiting to be sent. */
  remoteWorkouts: readonly RemoteWorkout[];
  activities: readonly IcuActivityImport[];
  weighIns: readonly WeighIn[];
  steps: readonly DailySteps[];
  /** Resting heart rate, HRV and measured sleep per day, from source intervals, already merged with `storedWellness`. */
  wellness: readonly DailyWellness[];
  untranslated: readonly IcuUntranslated[];
}>;

// ---------------------------------------------------------------------------------------------- keys and sports

/** The stable key of an imported item, from which `idOf` makes the record id. */
export function icuKey(kind: "event" | "activity", icuId: string): string;
export function icuKey(kind: "wellness", day: string, field: "weight" | "steps" | "wellness"): string;
export function icuKey(kind: IcuItemKind, icuId: string, field?: string): string {
  return field === undefined ? `intervals:${kind}:${icuId}` : `intervals:${kind}:${icuId}:${field}`;
}

/**
 * intervals.icu activity types whose meaning in Sinew is certain. Any other type is kept as it is, with a note.
 * Calisthenics has no type of its own there: it is uploaded as WeightTraining, which reads back as "strength".
 */
const ICU_TO_SPORT: ReadonlyMap<string, string> = new Map([
  ["Run", "running"],
  ["VirtualRun", "running"],
  ["TrailRun", "running"],
  ["Ride", "cycling"],
  ["VirtualRide", "cycling"],
  ["MountainBikeRide", "cycling"],
  ["GravelRide", "cycling"],
  ["Swim", "swimming"],
  ["Walk", "walking"],
  ["Hike", "hiking"],
  ["WeightTraining", "strength"],
  ["Rowing", "rowing"],
]);

const SPORT_TO_ICU: ReadonlyMap<string, string> = new Map([
  ["running", "Run"],
  ["cycling", "Ride"],
  ["swimming", "Swim"],
  ["walking", "Walk"],
  ["hiking", "Hike"],
  ["strength", "WeightTraining"],
  ["calisthenics", "WeightTraining"],
  ["rowing", "Rowing"],
]);

/** Types whose bare percentage in a workout step means percent of FTP (power). */
const POWER_TYPES: ReadonlySet<string> = new Set(["Ride", "VirtualRide", "MountainBikeRide", "GravelRide"]);

export type IcuSport = Readonly<{ sport: string; mapped: boolean }>;

/** The Sinew sport for an intervals.icu type; `null` when there is no type. */
export function icuSport(type: string | undefined): IcuSport | null {
  const raw = type?.trim() ?? "";
  if (raw === "") return null;
  const mapped = ICU_TO_SPORT.get(raw);
  return mapped === undefined ? { sport: raw, mapped: false } : { sport: mapped, mapped: true };
}

/** The intervals.icu type for a Sinew sport; `null` when no mapping is certain. */
export function icuTypeOf(sport: string): string | null {
  const key = sport.trim().toLowerCase();
  return SPORT_TO_ICU.get(key) ?? (ICU_TO_SPORT.has(sport.trim()) ? sport.trim() : null);
}

// ---------------------------------------------------------------------------------------------- dates

type LocalStart = Readonly<{ day: IsoDate; hour?: number; minute?: number }>;

const LOCAL_START = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/;

function localStart(value: string): LocalStart | null {
  const m = LOCAL_START.exec(value);
  if (m === null) return null;
  const day = m[1];
  if (!isIsoDate(day)) return null;
  if (m[2] === undefined || m[3] === undefined) return { day };
  const hour = Number(m[2]);
  const minute = Number(m[3]);
  const second = m[4] === undefined ? 0 : Number(m[4]);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return { day, hour, minute };
}

const two = (n: number): string => (n < 10 ? `0${n}` : `${n}`);

function positive(value: number | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

// ---------------------------------------------------------------------------------------------- script: icu -> ours

export type ScriptGap = Readonly<{ line: number; detail: string }>;

const SECTION_HEADERS: ReadonlySet<string> = new Set(["warmup", "warm up", "warm-up", "main set", "cooldown", "cool down", "cool-down"]);
const LABEL_WORD = /^\p{L}[\p{L}'-]*$/u;
const TIME = /^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,5})s)?$/;
const KM = /^(\d{1,4})(?:\.(\d{1,3}))?km$/;
const MTR = /^(\d{1,7})mtr$/;
const ZONE = /^[zZ]([1-7])$/;
const PERCENT = /^(\d{1,3})%$/;
const RANGE = /^(\d{1,3})-(\d{1,3})%$/;
const REPEAT = /^(\d{1,4})x$/i;

const wordsOf = (line: string): string[] => line.split(/[ \t]+/).filter((w) => w !== "");

function durationOf(token: string): IntervalDuration | null {
  const t = TIME.exec(token);
  if (t !== null && (t[1] !== undefined || t[2] !== undefined || t[3] !== undefined)) {
    const seconds = Number(t[1] ?? 0) * 3600 + Number(t[2] ?? 0) * 60 + Number(t[3] ?? 0);
    return seconds > 0 ? { seconds } : null;
  }
  const k = KM.exec(token);
  if (k !== null) {
    // Whole metres from the digits, so no floating-point product can drift.
    const fraction = (k[2] ?? "").padEnd(3, "0");
    const meters = Number(k[1]) * 1000 + Number(fraction);
    return meters > 0 ? { meters } : null;
  }
  const m = MTR.exec(token);
  if (m !== null) {
    const meters = Number(m[1]);
    return meters > 0 ? { meters } : null;
  }
  return null;
}

type Target = Readonly<{ target: IntensityTarget; ramp?: Readonly<{ from: number; to: number }> }>;

function isPace(token: string | undefined): boolean {
  return token !== undefined && token.toLowerCase() === "pace";
}

/** The target after the duration; `undefined` for none, `null` when the tokens are not certainly translatable. */
function targetOf(tokens: readonly string[], power: boolean): Target | undefined | null {
  const [first, second, third] = tokens;
  if (first === undefined) return undefined;
  const zone = ZONE.exec(first);
  if (zone !== null) return tokens.length === 1 ? { target: { zone: Number(zone[1]) as 1 | 2 | 3 | 4 | 5 | 6 | 7 } } : null;
  const percent = PERCENT.exec(first);
  if (percent !== null) {
    const value = Number(percent[1]);
    if (tokens.length === 2 && isPace(second)) return { target: { percent: value, of: "pace" } };
    if (tokens.length === 1 && power) return { target: { percent: value, of: "ftp" } };
    return null;
  }
  if (first.toLowerCase() === "ramp" && second !== undefined) {
    const range = RANGE.exec(second);
    if (range === null) return null;
    const from = Number(range[1]);
    const to = Number(range[2]);
    if (tokens.length === 3 && isPace(third)) return { target: { percent: to, of: "pace" }, ramp: { from, to } };
    if (tokens.length === 2 && power) return { target: { percent: to, of: "ftp" }, ramp: { from, to } };
  }
  return null;
}

function stepOf(text: string, power: boolean): Result<IntervalStep, string> {
  const tokens = wordsOf(text);
  let i = 0;
  const label: string[] = [];
  while (i < tokens.length && LABEL_WORD.test(tokens[i] ?? "")) label.push(tokens[i++] ?? "");
  const durationToken = tokens[i];
  if (durationToken === undefined) return err("a step without a duration or distance");
  const duration = durationOf(durationToken);
  if (duration === null) return err(`'${durationToken}' is not a duration or distance this translator is sure about`);
  const target = targetOf(tokens.slice(i + 1), power);
  if (target === null) return err(`'${tokens.slice(i + 1).join(" ")}' is not a target this translator is sure about`);
  return ok({
    kind: "interval",
    ...(label.length > 0 ? { label: label.join(" ") } : {}),
    duration,
    ...(target === undefined ? {} : { target: target.target }),
    ...(target?.ramp === undefined ? {} : { ramp: target.ramp }),
  });
}

/**
 * Translates an intervals.icu workout description into our script language, only when every line is certain:
 * steps `- [cue] <duration|distance> [Zn | N% Pace | ramp A-B% Pace]` (and `N%` / `ramp A-B%` of FTP for cycling types),
 * repeat headers `[Main set] Nx` closed by a blank line, and the section headers Warmup / Main set / Cooldown (dropped).
 * Anything else (heart-rate or pace zones, ranges, cadence, free text, strength lines) gives a gap: the caller keeps the
 * original text. `null` means an empty description.
 */
export function icuDescriptionToWorkout(description: string, icuType: string | undefined): Result<Workout | null, ScriptGap> {
  if (description.length > SCRIPT_LIMITS.maxInputLength) return err({ line: 1, detail: "the description is too long" });
  const power = icuType !== undefined && POWER_TYPES.has(icuType.trim());
  const top: Step[] = [];
  let block: { times: number; steps: IntervalStep[]; line: number } | null = null;
  const close = (): ScriptGap | null => {
    if (block === null) return null;
    if (block.steps.length === 0) return { line: block.line, detail: "a repeat without steps" };
    top.push({ kind: "repeat", times: block.times, steps: block.steps });
    block = null;
    return null;
  };
  const lines = description.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const lineNo = index + 1;
    const line = (lines[index] ?? "").trim();
    if (line === "") {
      const gap = close();
      if (gap !== null) return err(gap);
      continue;
    }
    if (line.startsWith("-")) {
      const step = stepOf(line.slice(1), power);
      if (!step.ok) return err({ line: lineNo, detail: step.error });
      if (block === null) top.push(step.value);
      else block.steps.push(step.value);
      continue;
    }
    const words = wordsOf(line);
    const repeat = REPEAT.exec(words[words.length - 1] ?? "");
    const prefix = (repeat === null ? words : words.slice(0, -1)).join(" ").toLowerCase();
    if (prefix !== "" && !SECTION_HEADERS.has(prefix)) return err({ line: lineNo, detail: "free text is kept only in the original description" });
    const gap = close();
    if (gap !== null) return err(gap);
    if (repeat !== null) {
      const times = Number(repeat[1]);
      if (times < 1 || times > SCRIPT_LIMITS.maxTimes) return err({ line: lineNo, detail: "repeat count out of range" });
      block = { times, steps: [], line: lineNo };
    }
  }
  const gap = close();
  if (gap !== null) return err(gap);
  if (top.length === 0) {
    return lines.every((l) => l.trim() === "") ? ok(null) : err({ line: 1, detail: "only section headers, no steps" });
  }
  // Our own parser is the judge: what it does not accept is not a translation.
  const reparsed = parseScript(printScript({ steps: top }));
  if (!reparsed.ok) return err({ line: 1, detail: `not valid in the Sinew script: ${reparsed.error[0]?.message ?? "unknown problem"}` });
  return ok(reparsed.value);
}

// ---------------------------------------------------------------------------------------------- script: ours -> icu

function printTime(total: number): string {
  const s = total % 60;
  const m = ((total - s) / 60) % 60;
  const h = (total - s - m * 60) / 3600;
  return `${h > 0 ? `${h}h` : ""}${m > 0 ? `${m}m` : ""}${s > 0 ? `${s}s` : ""}`;
}

function icuStepLine(step: Step, power: boolean): Result<string, string> {
  if (step.kind !== "interval") return err(`a ${step.kind} step has no certain intervals.icu form`);
  const parts: string[] = [];
  if (step.label !== undefined) {
    const words = wordsOf(step.label);
    // An empty label writes nothing and reads back as no label: it has no certain form.
    if (words.length === 0 || words.join(" ") !== step.label || !words.every((w) => LABEL_WORD.test(w))) return err(`the label '${step.label}' would be read back differently`);
    parts.push(step.label);
  }
  if ("seconds" in step.duration) {
    if (!Number.isInteger(step.duration.seconds)) return err("durations must be whole seconds");
    parts.push(printTime(step.duration.seconds));
  } else {
    const meters = step.duration.meters;
    if (!Number.isInteger(meters)) return err("distances must be whole metres");
    parts.push(meters % 1000 === 0 ? `${meters / 1000}km` : `${meters}mtr`);
  }
  const t = step.target;
  if (t !== undefined) {
    if ("zone" in t) parts.push(`Z${t.zone}`);
    else if ("rpe" in t) return err("an RPE target has no certain intervals.icu form");
    else {
      if (t.of === "hr") return err("a heart-rate percentage has no certain intervals.icu form");
      if (t.of === "ftp" && !power) return err("a percentage of FTP is sent only for cycling");
      const values = step.ramp === undefined ? [t.percent] : [step.ramp.from, step.ramp.to];
      if (!values.every((v) => Number.isInteger(v))) return err("percentages must be whole numbers");
      const pct = step.ramp === undefined ? `${t.percent}%` : `ramp ${step.ramp.from}-${step.ramp.to}%`;
      parts.push(t.of === "pace" ? `${pct} Pace` : pct);
    }
  }
  return ok(`- ${parts.join(" ")}`);
}

/** The intervals.icu text of one of our workouts, when every step has a certain form there (the inverse of the translator). */
export function workoutToIcuDescription(workout: Workout, icuType: string): Result<string, string> {
  if (workout.title !== undefined) return err("a script title has no place in the description (the name is sent apart)");
  const power = POWER_TYPES.has(icuType);
  const lines: string[] = [];
  for (const step of workout.steps) {
    if (step.kind === "repeat") {
      if (lines.length > 0 && lines[lines.length - 1] !== "") lines.push("");
      lines.push(`${step.times}x`);
      for (const inner of step.steps) {
        const line = icuStepLine(inner, power);
        if (!line.ok) return line;
        lines.push(line.value);
      }
      lines.push("");
      continue;
    }
    const line = icuStepLine(step, power);
    if (!line.ok) return line;
    lines.push(line.value);
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return ok(lines.join("\n"));
}

// ---------------------------------------------------------------------------------------------- events

type Converted<T> = Readonly<{ value: T | null; notes: readonly IcuUntranslated[] }>;

export type IcuWorkoutConversion = Readonly<{
  remote: RemoteWorkout | null;
  /** True when the script is our language; false when it is the original intervals.icu text (opaque) or empty. */
  translated: boolean;
  notes: readonly IcuUntranslated[];
}>;

/** One calendar event as a remote workout for `mergeRemote`. */
export function icuEventToRemote(event: IcuEvent): IcuWorkoutConversion {
  const note = (reason: IcuUntranslatedReason, detail: string): IcuUntranslated => ({ kind: "event", icuId: event.id, reason, detail });
  if (event.category !== "WORKOUT") return { remote: null, translated: false, notes: [note("not-a-workout", `category ${event.category}`)] };
  const start = localStart(event.start_date_local);
  if (start === null) return { remote: null, translated: false, notes: [note("invalid-date", event.start_date_local)] };
  const sport = icuSport(event.type);
  if (sport === null) return { remote: null, translated: false, notes: [note("no-sport", "the event has no type")] };
  const notes: IcuUntranslated[] = [];
  if (!sport.mapped) notes.push(note("sport-unmapped", sport.sport));
  const name = event.name?.trim() ?? "";
  if (name === "") notes.push(note("no-title", `title taken from the type ${sport.sport}`));
  const description = event.description ?? "";
  const translation = icuDescriptionToWorkout(description, event.type);
  let script: string;
  let workout: Workout | null = null;
  if (translation.ok) {
    workout = translation.value;
    script = workout === null ? "" : printScript(workout);
  } else {
    script = description;
    notes.push(note("script-opaque", `line ${translation.error.line}: ${translation.error.detail}`));
  }
  let durationSeconds: number | undefined;
  if (positive(event.moving_time)) durationSeconds = event.moving_time;
  else {
    if (event.moving_time !== undefined) notes.push(note("field-dropped", `moving_time ${event.moving_time}`));
    // The script's own time counts only when it is exact (no reps, no distance without a pace): never a guess.
    const own = workout === null ? null : workoutDuration(workout);
    if (own !== null && own.exact && own.seconds > 0) durationSeconds = own.seconds;
  }
  // intervals.icu stores a date-only event at 00:00: midnight here means "no time fixed".
  const timed = start.hour !== undefined && start.minute !== undefined && !(start.hour === 0 && start.minute === 0);
  const remote: RemoteWorkout = {
    externalId: event.id,
    day: start.day,
    ...(timed ? { startTime: `${two(start.hour ?? 0)}:${two(start.minute ?? 0)}` } : {}),
    title: name === "" ? sport.sport : name,
    sport: sport.sport,
    script,
    ...(durationSeconds === undefined ? {} : { durationSeconds }),
  };
  return { remote, translated: translation.ok, notes };
}

// ---------------------------------------------------------------------------------------------- activities

const DROPPABLE: ReadonlyMap<ActivityError, keyof ActivityInput> = new Map([
  ["invalid-distance", "distanceMeters"],
  ["invalid-elevation", "elevationGainMeters"],
  ["invalid-heart-rate", "avgHeartRate"],
  ["invalid-energy", "energyKcal"],
] as const);

function withoutField(input: ActivityInput, field: keyof ActivityInput): ActivityInput {
  const copy: Record<string, unknown> = { ...input };
  delete copy[field];
  return copy as ActivityInput;
}

function icuActivity(a: IcuActivity, options: IcuImportOptions): Converted<IcuActivityImport> {
  const note = (reason: IcuUntranslatedReason, detail: string): IcuUntranslated => ({ kind: "activity", icuId: a.id, reason, detail });
  if (a.external_id !== undefined && options.ownExternalIds.has(a.external_id)) {
    return { value: null, notes: [note("echo-of-local-session", `external_id ${a.external_id}`)] };
  }
  const start = localStart(a.start_date_local);
  if (start === null) return { value: null, notes: [note("invalid-date", a.start_date_local)] };
  const sport = icuSport(a.type);
  if (sport === null) return { value: null, notes: [note("no-sport", "the activity has no type")] };
  const notes: IcuUntranslated[] = [];
  if (!sport.mapped) notes.push(note("sport-unmapped", sport.sport));
  // Moving time is the session's own length; elapsed time only when moving time is missing.
  const durationSeconds = positive(a.moving_time) ? a.moving_time : positive(a.elapsed_time) ? a.elapsed_time : undefined;
  if (durationSeconds === undefined) return { value: null, notes: [...notes, note("no-duration", "neither moving_time nor elapsed_time is positive")] };
  let input: ActivityInput = {
    id: options.idOf(icuKey("activity", a.id)),
    source: "intervals",
    sport: sport.sport,
    day: start.day,
    ...(start.hour === undefined || start.minute === undefined ? {} : { startMinute: start.hour * 60 + start.minute }),
    durationSeconds,
    ...(a.distance === undefined ? {} : { distanceMeters: a.distance }),
    ...(a.total_elevation_gain === undefined ? {} : { elevationGainMeters: a.total_elevation_gain }),
    ...(a.average_heartrate === undefined ? {} : { avgHeartRate: a.average_heartrate }),
    ...(a.calories === undefined ? {} : { energyKcal: a.calories }),
    externalId: a.id,
  };
  // The factory is the only judge of a valid activity; an invalid optional field is dropped and reported, not fixed.
  for (let attempt = 0; attempt <= DROPPABLE.size; attempt += 1) {
    const made = createActivity(input);
    if (made.ok) {
      const value: IcuActivityImport = {
        activity: made.value,
        ...(a.paired_event_id === undefined ? {} : { pairedEventId: a.paired_event_id }),
        ...(a.source === undefined ? {} : { origin: a.source }),
      };
      return { value, notes };
    }
    const field = DROPPABLE.get(made.error);
    if (field === undefined) return { value: null, notes: [...notes, note("rejected", made.error)] };
    notes.push(note("field-dropped", `${field}: ${made.error}`));
    input = withoutField(input, field);
  }
  return { value: null, notes: [...notes, note("rejected", "too many invalid fields")] };
}

// ---------------------------------------------------------------------------------------------- wellness

type WellnessOut = Readonly<{ weighIn: WeighIn | null; steps: DailySteps | null; wellness: DailyWellness | null; notes: readonly IcuUntranslated[] }>;

/** Seconds to whole minutes, to the nearest minute (half up). Only a change of unit: the domain has no Math. */
function minutesFromSeconds(secs: number): number {
  const rest = secs % 60;
  return (secs - rest) / 60 + (rest >= 30 ? 1 : 0);
}

/**
 * Resting heart rate, HRV and measured sleep of one day, as a remote entry (source intervals). The HRV measure is not
 * declared by the payload, so it stays `unspecified` and is never converted. A value of 0 is "not recorded".
 */
function icuWellnessEntry(w: IcuWellness, day: IsoDate, id: string, note: (reason: IcuUntranslatedReason, detail: string) => IcuUntranslated, notes: IcuUntranslated[]): DailyWellness | null {
  const given: { [F in "restingHeartRate" | "hrv" | "sleepMinutes"]?: WellnessReadingInput } = {};
  const take = (field: "restingHeartRate" | "hrv" | "sleepMinutes", raw: number | undefined, label: string, convert: (n: number) => number, extra: { method?: "unspecified" }): void => {
    if (raw === undefined) return;
    if (raw === 0) {
      notes.push(note("zero-wellness", label));
      return;
    }
    const value = Number.isFinite(raw) ? convert(raw) : raw;
    if (!isWellnessValue(field, value)) {
      notes.push(note("invalid-wellness", label));
      return;
    }
    given[field] = { value, source: "intervals", ...extra };
  };
  take("restingHeartRate", w.restingHR, "restingHR", (n) => n, {});
  take("hrv", w.hrv, "hrv", (n) => n, { method: "unspecified" });
  take("sleepMinutes", w.sleepSecs, "sleepSecs", (n) => (n > 0 ? minutesFromSeconds(n) : n), {});
  if (Object.keys(given).length === 0) return null;
  const made = createDailyWellness({ id, day, ...given });
  if (!made.ok) {
    notes.push(note("rejected", `wellness: ${made.error}`));
    return null;
  }
  return made.value;
}

function icuWellness(w: IcuWellness, options: IcuImportOptions, localWeighInDays: ReadonlySet<string>): WellnessOut {
  const note = (reason: IcuUntranslatedReason, detail: string): IcuUntranslated => ({ kind: "wellness", icuId: w.id, reason, detail });
  if (!isIsoDate(w.id)) return { weighIn: null, steps: null, wellness: null, notes: [note("invalid-date", w.id)] };
  const day = w.id;
  const notes: IcuUntranslated[] = [];
  let weighIn: WeighIn | null = null;
  if (w.weight !== undefined) {
    if (!options.importWeight) notes.push(note("weight-import-off", "weight import is switched off"));
    else if (localWeighInDays.has(day)) notes.push(note("weight-kept-local", "a weigh-in from the check-in or the scale exists"));
    else {
      const made = createWeighIn({ id: options.idOf(icuKey("wellness", day, "weight")), day, weightKg: w.weight, source: "intervals" });
      if (made.ok) weighIn = made.value;
      else notes.push(note("invalid-weight", made.error));
    }
  }
  if (w.bodyFat !== undefined) notes.push(note("body-fat-not-imported", "body fat from intervals.icu has no reliable provenance"));
  let steps: DailySteps | null = null;
  if (w.steps !== undefined) {
    if (w.steps === 0) notes.push(note("zero-steps", "0 steps cannot be told apart from no data"));
    else if (!Number.isInteger(w.steps) || w.steps < 0) notes.push(note("invalid-steps", `${w.steps}`));
    else {
      const id = options.idOf(icuKey("wellness", day, "steps"));
      if (id.trim() === "") notes.push(note("rejected", "invalid-id"));
      else steps = Object.freeze({ id, day, steps: w.steps, source: "intervals", provenance: "measured", scope: "whole-day" });
    }
  }
  const stored = options.storedWellness?.find((e) => e.day === day);
  const remote = icuWellnessEntry(w, day, stored?.id ?? options.idOf(icuKey("wellness", day, "wellness")), note, notes);
  let wellness: DailyWellness | null = remote;
  if (remote !== null && stored !== undefined) {
    const merged = mergeWellness(stored, remote);
    if (merged.ok) {
      wellness = merged.value;
      for (const field of ["restingHeartRate", "hrv", "sleepMinutes"] as const) {
        if (stored[field]?.source === "user" && remote[field] !== undefined) notes.push(note("wellness-kept-local", field));
      }
    } else {
      wellness = null;
      notes.push(note("rejected", `wellness: ${merged.error}`));
    }
  }
  return { weighIn, steps, wellness, notes };
}

// ---------------------------------------------------------------------------------------------- whole payload

function firstById<T extends Readonly<{ id: string }>>(items: readonly T[], kind: IcuItemKind, notes: IcuUntranslated[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) {
      notes.push({ kind, icuId: item.id, reason: "duplicate", detail: "the same id appears more than once: the first is kept" });
      continue;
    }
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/**
 * Converts a read of intervals.icu. Deterministic: the same payload and options always give the same result, and the
 * ids come only from `idOf` of stable keys, so importing twice changes nothing. Every item either becomes a domain value
 * or leaves at least one entry in `untranslated`; items that convert may leave notes too (a dropped field, an opaque script).
 */
export function fromIntervals(payload: IcuPayload, options: IcuImportOptions): IcuImport {
  const untranslated: IcuUntranslated[] = [];
  const remoteWorkouts: RemoteWorkout[] = [];
  for (const event of firstById(payload.events, "event", untranslated)) {
    const converted = icuEventToRemote(event);
    untranslated.push(...converted.notes);
    if (converted.remote !== null) remoteWorkouts.push(converted.remote);
  }
  const activities: IcuActivityImport[] = [];
  for (const activity of firstById(payload.activities, "activity", untranslated)) {
    const converted = icuActivity(activity, options);
    untranslated.push(...converted.notes);
    if (converted.value !== null) activities.push(converted.value);
  }
  const localDays = new Set<string>(options.weighIns.filter((w) => w.source !== "intervals").map((w) => w.day));
  const weighIns: WeighIn[] = [];
  const steps: DailySteps[] = [];
  const wellness: DailyWellness[] = [];
  for (const day of firstById(payload.wellness, "wellness", untranslated)) {
    const converted = icuWellness(day, options, localDays);
    untranslated.push(...converted.notes);
    if (converted.weighIn !== null) weighIns.push(converted.weighIn);
    if (converted.steps !== null) steps.push(converted.steps);
    if (converted.wellness !== null) wellness.push(converted.wellness);
  }
  return Object.freeze({
    remoteWorkouts: Object.freeze(remoteWorkouts),
    activities: Object.freeze(activities),
    weighIns: Object.freeze(weighIns),
    steps: Object.freeze(steps),
    wellness: Object.freeze(wellness),
    untranslated: Object.freeze(untranslated),
  });
}

// ---------------------------------------------------------------------------------------------- write body (never sent here)

/** The fields of an intervals.icu event this app may write. Wire names. */
export type IcuEventBody = Readonly<{
  category?: "WORKOUT";
  start_date_local?: string;
  type?: string;
  name?: string;
  description?: string;
  moving_time?: number;
}>;

export type IcuUpdate =
  | Readonly<{ kind: "create"; body: IcuEventBody }>
  | Readonly<{ kind: "update"; eventId: string; body: IcuEventBody }>
  | Readonly<{ kind: "unchanged"; eventId: string }>;

export type IcuUpdateErrorCode =
  /** Only a workout the user queued (`needs-send`) gets a body. */
  | "not-queued"
  | "missing-previous"
  | "previous-mismatch"
  | "previous-unreadable"
  | "unmapped-sport"
  | "script-not-representable"
  | "duration-not-whole-seconds"
  /** intervals.icu keeps its duration when ours is removed: refused rather than leaving the two different. */
  | "duration-removed";

export type IcuUpdateError = Readonly<{ code: IcuUpdateErrorCode; detail: string }>;

const updateError = (code: IcuUpdateErrorCode, detail: string): Result<never, IcuUpdateError> => err({ code, detail });

function startOf(w: Readonly<{ day: IsoDate; startTime?: string }>): string {
  return `${w.day}T${w.startTime ?? "00:00"}:00`;
}

/**
 * The description to send for a script. Our language is printed in the intervals.icu syntax; text that was imported
 * as opaque (`previousOpaque`) and is still not our language is sent exactly as the user left it.
 */
function descriptionFor(script: string, icuType: string, previousOpaque: boolean): Result<string, IcuUpdateError> {
  if (script.trim() === "") return ok("");
  const parsed = parseScript(script);
  if (parsed.ok) {
    const printed = workoutToIcuDescription(parsed.value, icuType);
    if (printed.ok) return printed;
    if (!previousOpaque) return updateError("script-not-representable", printed.error);
  } else if (!previousOpaque) {
    return updateError("script-not-representable", parsed.error[0]?.message ?? "the script does not parse");
  }
  return ok(script);
}

function wholeSeconds(seconds: number): Result<number, IcuUpdateError> {
  return Number.isInteger(seconds) ? ok(seconds) : updateError("duration-not-whole-seconds", `${seconds}`);
}

/**
 * The request body for "Send to intervals.icu", built and NOT sent. A workout without `externalId` gives a "create"
 * body; one already on intervals.icu gives an "update" carrying ONLY the fields that differ from `previous` (the event as
 * last read), so nothing the user did not change is rewritten there.
 */
export function buildIcuUpdate(planned: PlannedWorkout, previous?: IcuEvent): Result<IcuUpdate, IcuUpdateError> {
  if (planned.sync !== "needs-send") return updateError("not-queued", `sync is ${planned.sync}`);
  if (planned.externalId === undefined) {
    if (previous !== undefined) return updateError("previous-mismatch", "a workout not on intervals.icu has no previous event");
    const type = icuTypeOf(planned.sport);
    if (type === null) return updateError("unmapped-sport", planned.sport);
    const description = descriptionFor(planned.script, type, false);
    if (!description.ok) return description;
    let moving: number | undefined;
    if (planned.durationSeconds !== undefined) {
      const s = wholeSeconds(planned.durationSeconds);
      if (!s.ok) return s;
      moving = s.value;
    }
    const body: IcuEventBody = {
      category: "WORKOUT",
      start_date_local: startOf(planned),
      type,
      name: planned.title,
      description: description.value,
      ...(moving === undefined ? {} : { moving_time: moving }),
    };
    return ok({ kind: "create", body });
  }
  if (previous === undefined) return updateError("missing-previous", `event ${planned.externalId}`);
  if (previous.id !== planned.externalId) return updateError("previous-mismatch", `${previous.id} is not ${planned.externalId}`);
  const before = icuEventToRemote(previous);
  if (before.remote === null) return updateError("previous-unreadable", before.notes[0]?.detail ?? "unreadable");
  const was = before.remote;
  const body: { -readonly [K in keyof IcuEventBody]: IcuEventBody[K] } = {};
  if (planned.day !== was.day || planned.startTime !== was.startTime) body.start_date_local = startOf(planned);
  if (planned.title !== was.title) body.name = planned.title;
  let type = previous.type?.trim() ?? "";
  if (planned.sport !== was.sport) {
    const mapped = icuTypeOf(planned.sport);
    if (mapped === null) return updateError("unmapped-sport", planned.sport);
    if (mapped !== type) body.type = mapped;
    type = mapped;
  }
  if (planned.script !== was.script) {
    const description = descriptionFor(planned.script, type, !before.translated && was.script !== "");
    if (!description.ok) return description;
    if (description.value !== (previous.description ?? "")) body.description = description.value;
  }
  if (planned.durationSeconds !== was.durationSeconds) {
    if (planned.durationSeconds === undefined) return updateError("duration-removed", `was ${was.durationSeconds ?? "unknown"}`);
    const s = wholeSeconds(planned.durationSeconds);
    if (!s.ok) return s;
    if (s.value !== previous.moving_time) body.moving_time = s.value;
  }
  return ok(Object.keys(body).length === 0 ? { kind: "unchanged", eventId: previous.id } : { kind: "update", eventId: previous.id, body });
}
