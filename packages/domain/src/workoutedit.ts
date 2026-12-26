import { err, ok, type Result } from "./result";
import {
  intervalSeconds,
  MAX_PREVIEW_BARS,
  parseScript,
  previewBars,
  printScript,
  setWorkSeconds,
  type IntensityTarget,
  type IntervalDuration,
  type IntervalStep,
  type StrengthLoad,
  type ScriptTimeOptions,
  type Step,
  type Workout,
} from "./script";

/**
 * The pure half of the workout editor: structural edits on the script AST, a stable address for every step, the
 * «understanding» of a workout as DATA (no interface text), and the map between preview bars and steps.
 *
 * Every edit returns a NEW workout and never touches its input. The parser is the only judge of a valid workout: an edit
 * is accepted only when `parseScript(printScript(result))` gives `result` back, so the limits and ranges of the language
 * (zones Z1..Z7, percentages, rpe 1..10, depth, total repeats, 24 h, 1000 km...) live in one place.
 *
 * Nothing here decides a threshold, a zone or any physiological number: the user's reference values (threshold pace,
 * FTP, heart rate) come from the caller and are only used to turn «N % of X» into the concrete X.
 */

// ---------------------------------------------------------------------------------------------- addressing

/**
 * The address of a step: indexes from `workout.steps` down through the `steps` of blocks. `[2, 0]` is the first step
 * inside the third top-level step. A path names a position in the tree, so it stays valid while the tree around it
 * does not change shape, and every preview bar carries the path of its step (see `previewBars`).
 */
export type StepPath = readonly number[];

export type EditErrorCode =
  /** The path does not name a step (or, for an insertion, a position) of this workout. */
  | "invalid-path"
  /** The step at the path is not of the kind the edit applies to. */
  | "wrong-kind"
  /** A value the edit was given is out of shape (not a positive number, a ramp without a percentage...). */
  | "invalid-value"
  /** The edit would leave a block with no steps. */
  | "empty-block"
  /** The edit would leave the workout with no steps. */
  | "empty-workout"
  /** A step cannot be moved inside itself. */
  | "into-itself"
  /** The result is not a valid script: the parser's own message is in `detail`. */
  | "invalid-workout";

export type EditError = Readonly<{ code: EditErrorCode; detail: string }>;

const fail = (code: EditErrorCode, detail: string): Result<never, EditError> => err({ code, detail });

type BlockStep = Extract<Step, { steps: readonly Step[] }>;

const isBlock = (step: Step): step is BlockStep => step.kind === "repeat" || step.kind === "circuit" || step.kind === "emom" || step.kind === "amrap";

function isIndex(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function isPath(path: StepPath): boolean {
  return path.every(isIndex);
}

const showPath = (path: StepPath): string => `[${path.join(", ")}]`;

/** The step at `path`, or `undefined` when the path names none. */
export function stepAt(workout: Workout, path: StepPath): Step | undefined {
  if (path.length === 0 || !isPath(path)) return undefined;
  let steps: readonly Step[] = workout.steps;
  let step: Step | undefined;
  for (let depth = 0; depth < path.length; depth++) {
    step = steps[path[depth] as number];
    if (step === undefined) return undefined;
    if (depth < path.length - 1) {
      if (!isBlock(step)) return undefined;
      steps = step.steps;
    }
  }
  return step;
}

/** Every step's path, in script order (a block before its steps). */
export function stepPaths(workout: Workout): StepPath[] {
  const out: StepPath[] = [];
  const walk = (steps: readonly Step[], parent: StepPath): void => {
    steps.forEach((step, index) => {
      const path = [...parent, index];
      out.push(path);
      if (isBlock(step)) walk(step.steps, path);
    });
  };
  walk(workout.steps, []);
  return out;
}

/** True when `path` is `ancestor` or lies inside it. */
export function isWithin(path: StepPath, ancestor: StepPath): boolean {
  return ancestor.length <= path.length && ancestor.every((v, i) => path[i] === v);
}

/** A string key for a path (`"2.0"`), for lists and selections in the interface. */
export function pathKey(path: StepPath): string {
  return path.join(".");
}

// ---------------------------------------------------------------------------------------------- the judge

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * The canonical script of a workout, accepted only when the parser reads it back as the same workout. Every edit
 * passes through the same check, so an edit can never produce a workout the script language cannot hold.
 */
export function workoutToScript(workout: Workout): Result<string, EditError> {
  const checked = canonical(workout);
  return checked.ok ? ok(checked.value.text) : checked;
}

function canonical(workout: Workout): Result<Readonly<{ text: string; workout: Workout }>, EditError> {
  if (workout.steps.length === 0) return fail("empty-workout", "the workout has no steps");
  const text = printScript(workout);
  const parsed = parseScript(text);
  if (!parsed.ok) {
    const first = parsed.error[0];
    return fail("invalid-workout", first === undefined ? "the script does not parse" : `line ${first.line}, column ${first.column}: ${first.message}`);
  }
  if (!sameValue(parsed.value, workout)) return fail("invalid-workout", "the script would be read back differently");
  return ok({ text, workout: parsed.value });
}

/** The edited workout as the parser reads it back: canonical, and sharing nothing with the input. */
function judged(workout: Workout): Result<Workout, EditError> {
  const checked = canonical(workout);
  return checked.ok ? ok(checked.value.workout) : checked;
}

// ---------------------------------------------------------------------------------------------- immutable rewrites

type StepsEdit = (steps: readonly Step[]) => Result<readonly Step[], EditError>;

/** Rewrites the list of steps that contains the position `parent` names (`[]` = the top level). */
function editList(steps: readonly Step[], parent: StepPath, edit: StepsEdit): Result<readonly Step[], EditError> {
  if (parent.length === 0) return edit(steps);
  const [head, ...rest] = parent;
  const step = steps[head as number];
  if (step === undefined || !isBlock(step)) return fail("invalid-path", `no block at index ${head ?? "?"}`);
  const inner = editList(step.steps, rest, edit);
  if (!inner.ok) return inner;
  if (inner.value.length === 0) return fail("empty-block", `the ${step.kind} block would have no steps`);
  const copy = [...steps];
  const replaced: BlockStep = { ...step, steps: inner.value };
  copy[head as number] = replaced;
  return ok(copy);
}

function editWorkout(workout: Workout, parent: StepPath, edit: StepsEdit): Result<Workout, EditError> {
  if (!isPath(parent)) return fail("invalid-path", showPath(parent));
  const steps = editList(workout.steps, parent, edit);
  if (!steps.ok) return steps;
  if (steps.value.length === 0) return fail("empty-workout", "the workout would have no steps");
  return judged({ ...workout, steps: steps.value });
}

const parentOf = (path: StepPath): StepPath => path.slice(0, -1);
const lastOf = (path: StepPath): number => path[path.length - 1] as number;

function replaceStep(workout: Workout, path: StepPath, change: (step: Step) => Result<Step, EditError>): Result<Workout, EditError> {
  if (path.length === 0 || !isPath(path)) return fail("invalid-path", showPath(path));
  return editWorkout(workout, parentOf(path), (steps) => {
    const index = lastOf(path);
    const step = steps[index];
    if (step === undefined) return fail("invalid-path", showPath(path));
    const changed = change(step);
    if (!changed.ok) return changed;
    const copy = [...steps];
    copy[index] = changed.value;
    return ok(copy);
  });
}

// ---------------------------------------------------------------------------------------------- structural edits

/** Inserts `step` so that it ends up at `at` (the last index may be the length of its list, to append). */
export function insertStep(workout: Workout, at: StepPath, step: Step): Result<Workout, EditError> {
  if (at.length === 0 || !isPath(at)) return fail("invalid-path", showPath(at));
  return editWorkout(workout, parentOf(at), (steps) => {
    const index = lastOf(at);
    if (index > steps.length) return fail("invalid-path", showPath(at));
    return ok([...steps.slice(0, index), step, ...steps.slice(index)]);
  });
}

/** Removes the step at `path`. A block or the workout is never left empty: remove the block instead. */
export function removeStep(workout: Workout, path: StepPath): Result<Workout, EditError> {
  if (path.length === 0 || !isPath(path)) return fail("invalid-path", showPath(path));
  return editWorkout(workout, parentOf(path), (steps) => {
    const index = lastOf(path);
    if (steps[index] === undefined) return fail("invalid-path", showPath(path));
    return ok([...steps.slice(0, index), ...steps.slice(index + 1)]);
  });
}

/** A copy of the step at `path`, placed right after it. */
export function duplicateStep(workout: Workout, path: StepPath): Result<Workout, EditError> {
  const step = stepAt(workout, path);
  if (step === undefined) return fail("invalid-path", showPath(path));
  return insertStep(workout, [...parentOf(path), lastOf(path) + 1], step);
}

/**
 * Where the step at `from` ends up when moved to the position `to` (a position in the workout BEFORE the move, as an
 * insertion point: the last index may be the length of its list). `null` when `to` lies inside the moved step.
 */
export function movedPath(from: StepPath, to: StepPath): StepPath | null {
  if (from.length === 0 || to.length === 0 || (to.length > from.length && isWithin(to, from))) return null;
  const level = from.length - 1;
  const sameParentUpToLevel = from.slice(0, level).every((v, i) => to[i] === v);
  if (!sameParentUpToLevel || to.length <= level) return to;
  const at = to[level] as number;
  if (at <= lastOf(from)) return to;
  // The step left its list first: positions after it shift back by one.
  return [...to.slice(0, level), at - 1, ...to.slice(level + 1)];
}

/** Moves the step at `from` to the position `to` (see `movedPath`), anywhere in the tree. */
export function moveStep(workout: Workout, from: StepPath, to: StepPath): Result<Workout, EditError> {
  const step = stepAt(workout, from);
  if (step === undefined) return fail("invalid-path", showPath(from));
  if (!isPath(to)) return fail("invalid-path", showPath(to));
  const target = movedPath(from, to);
  if (target === null) return fail("into-itself", `${showPath(to)} lies inside ${showPath(from)}`);
  const without = editList(workout.steps, parentOf(from), (steps) => ok([...steps.slice(0, lastOf(from)), ...steps.slice(lastOf(from) + 1)]));
  if (!without.ok) return without;
  return insertStep({ ...workout, steps: without.value }, target, step);
}

/** Wraps `count` consecutive steps, starting at `first`, into `times x ( ... )`. */
export function wrapInRepeat(workout: Workout, first: StepPath, count: number, times: number): Result<Workout, EditError> {
  if (first.length === 0 || !isPath(first)) return fail("invalid-path", showPath(first));
  if (!Number.isSafeInteger(count) || count < 1) return fail("invalid-value", `count ${count}`);
  if (!Number.isSafeInteger(times) || times < 1) return fail("invalid-value", `times ${times}`);
  return editWorkout(workout, parentOf(first), (steps) => {
    const start = lastOf(first);
    if (start + count > steps.length) return fail("invalid-path", `${showPath(first)} + ${count} steps`);
    return ok([...steps.slice(0, start), { kind: "repeat", times, steps: steps.slice(start, start + count) }, ...steps.slice(start + count)]);
  });
}

/** Replaces the repeat at `path` with its steps, once: `3x (a, b)` becomes `a, b`. */
export function unwrapRepeat(workout: Workout, path: StepPath): Result<Workout, EditError> {
  const step = stepAt(workout, path);
  if (step === undefined) return fail("invalid-path", showPath(path));
  if (step.kind !== "repeat") return fail("wrong-kind", `a ${step.kind} step is not a repeat`);
  return editWorkout(workout, parentOf(path), (steps) => ok([...steps.slice(0, lastOf(path)), ...step.steps, ...steps.slice(lastOf(path) + 1)]));
}

/** Sets the count of a block: repetitions of a repeat, rounds of a circuit, minutes of an EMOM or AMRAP. */
export function setBlockCount(workout: Workout, path: StepPath, count: number): Result<Workout, EditError> {
  return replaceStep(workout, path, (step) => {
    if (step.kind === "repeat") return ok({ ...step, times: count });
    if (step.kind === "circuit") return ok({ ...step, rounds: count });
    if (step.kind === "emom" || step.kind === "amrap") return ok({ ...step, minutes: count });
    return fail("wrong-kind", `a ${step.kind} step has no count`);
  });
}

// ---------------------------------------------------------------------------------------------- value edits

/** Sets the length of an interval (time or distance) or of a rest (time only). */
export function setStepLength(workout: Workout, path: StepPath, length: IntervalDuration): Result<Workout, EditError> {
  return replaceStep(workout, path, (step) => {
    if (step.kind === "interval") return ok({ ...step, duration: "seconds" in length ? { seconds: length.seconds } : { meters: length.meters } });
    if (step.kind === "rest") return "seconds" in length ? ok({ kind: "rest", seconds: length.seconds }) : fail("invalid-value", "a rest is measured in time");
    return fail("wrong-kind", `a ${step.kind} step has no single length`);
  });
}

/** The intensity of an interval: a target, and a ramp (percent at start and end) only with a percentage target. */
export type Intensity = Readonly<{ target: IntensityTarget; ramp?: Readonly<{ from: number; to: number }> }>;

/** Sets (or, with `null`, removes) the intensity of an interval. The values are checked by the parser's own rules. */
export function setIntensity(workout: Workout, path: StepPath, intensity: Intensity | null): Result<Workout, EditError> {
  if (intensity?.ramp !== undefined) {
    if (!("percent" in intensity.target)) return fail("invalid-value", "a ramp needs a percentage target");
    if (intensity.ramp.to !== intensity.target.percent) return fail("invalid-value", "the ramp must end at the target percentage");
  }
  return replaceStep(workout, path, (step) => {
    if (step.kind !== "interval") return fail("wrong-kind", `a ${step.kind} step has no intensity`);
    const plain: IntervalStep = { kind: "interval", ...(step.label !== undefined ? { label: step.label } : {}), duration: step.duration };
    if (intensity === null) return ok(plain);
    return ok({ ...plain, target: intensity.target, ...(intensity.ramp !== undefined ? { ramp: intensity.ramp } : {}) });
  });
}

/** A change to a strength step: what is given is set, `null` removes an optional part, what is absent stays. */
export type StrengthPatch = Readonly<{
  sets?: number;
  reps?: number | Readonly<{ seconds: number }>;
  load?: StrengthLoad | null;
  restSeconds?: number | null;
  rir?: number | null;
}>;

/** Sets, reps (or a hold), load, rest and RIR of a strength step; the exercise and the notes are kept. The values are checked by the parser's own rules. */
export function setStrength(workout: Workout, path: StepPath, patch: StrengthPatch): Result<Workout, EditError> {
  return replaceStep(workout, path, (step) => {
    if (step.kind !== "strength") return fail("wrong-kind", `a ${step.kind} step has no sets`);
    const { load, restSeconds, rir, ...core } = step;
    const nextLoad = patch.load === undefined ? load : (patch.load ?? undefined);
    const nextRest = patch.restSeconds === undefined ? restSeconds : (patch.restSeconds ?? undefined);
    const nextRir = patch.rir === undefined ? rir : (patch.rir ?? undefined);
    return ok({
      ...core,
      ...(patch.sets === undefined ? {} : { sets: patch.sets }),
      ...(patch.reps === undefined ? {} : { reps: patch.reps }),
      ...(nextLoad === undefined ? {} : { load: nextLoad }),
      ...(nextRest === undefined ? {} : { restSeconds: nextRest }),
      ...(nextRir === undefined ? {} : { rir: nextRir }),
    });
  });
}

export type ScaleOptions = Readonly<{
  /** Scaled times are rounded to the nearest multiple of this many seconds (a whole number, at least 1). */
  roundSeconds: number;
  /** When given, distance intervals are scaled too, rounded to this many metres; otherwise they stay as they are. */
  roundMeters?: number;
}>;

/** Nearest multiple of `unit` (halves go up), never below one unit. Both are positive. */
function roundTo(value: number, unit: number): number {
  const q = value / unit;
  const whole = q - (q % 1);
  const n = q - whole >= 0.5 ? whole + 1 : whole;
  return (n < 1 ? 1 : n) * unit;
}

/**
 * Scales the time of the workout by `factor`: interval times and rest steps (and distances, with `roundMeters`).
 * Strength sets, their rests and holds, and EMOM/AMRAP lengths are fixed prescriptions and stay as they are.
 */
export function scaleWorkout(workout: Workout, factor: number, options: ScaleOptions): Result<Workout, EditError> {
  if (!Number.isFinite(factor) || factor <= 0) return fail("invalid-value", `factor ${factor}`);
  if (!Number.isSafeInteger(options.roundSeconds) || options.roundSeconds < 1) return fail("invalid-value", `roundSeconds ${options.roundSeconds}`);
  const roundMeters = options.roundMeters;
  if (roundMeters !== undefined && (!Number.isSafeInteger(roundMeters) || roundMeters < 1)) return fail("invalid-value", `roundMeters ${roundMeters}`);
  const scale = (steps: readonly Step[]): Step[] =>
    steps.map((step): Step => {
      if (step.kind === "rest") return { kind: "rest", seconds: roundTo(step.seconds * factor, options.roundSeconds) };
      if (step.kind === "interval") {
        if ("seconds" in step.duration) return { ...step, duration: { seconds: roundTo(step.duration.seconds * factor, options.roundSeconds) } };
        return roundMeters === undefined ? step : { ...step, duration: { meters: roundTo(step.duration.meters * factor, roundMeters) } };
      }
      if (isBlock(step)) return { ...step, steps: scale(step.steps) };
      return step;
    });
  return judged({ ...workout, steps: scale(workout.steps) });
}

// ---------------------------------------------------------------------------------------------- preview <-> step

export type PreviewSegment = Readonly<{
  /** Index of the first and last bar of the run, in `previewBars(workout, options)`. */
  firstBar: number;
  lastBar: number;
  startSeconds: number;
  endSeconds: number;
}>;

export type PreviewSelection = Readonly<{
  /** Each run of consecutive bars that belong to the step (a repeated step has one run per repetition). */
  segments: readonly PreviewSegment[];
  /** False when the preview was cut at `MAX_PREVIEW_BARS`: later repetitions may be missing. */
  complete: boolean;
}>;

/**
 * The bars of the step at `path` (a block: the bars of everything inside it). The other direction needs no function:
 * every bar carries the `path` of its step. A step with no known time has no bars (and no segment).
 */
export function previewSegmentAt(workout: Workout, path: StepPath, options: ScriptTimeOptions = {}): Result<PreviewSelection, EditError> {
  if (stepAt(workout, path) === undefined) return fail("invalid-path", showPath(path));
  const bars = previewBars(workout, options);
  const segments: PreviewSegment[] = [];
  let open: { firstBar: number; lastBar: number; startSeconds: number; endSeconds: number } | null = null;
  bars.forEach((bar, index) => {
    if (isWithin(bar.path, path)) {
      if (open === null) open = { firstBar: index, lastBar: index, startSeconds: bar.startSeconds, endSeconds: bar.startSeconds + bar.durationSeconds };
      else {
        open.lastBar = index;
        open.endSeconds = bar.startSeconds + bar.durationSeconds;
      }
    } else if (open !== null) {
      segments.push(open);
      open = null;
    }
  });
  if (open !== null) segments.push(open);
  return ok({ segments, complete: bars.length < MAX_PREVIEW_BARS });
}

// ---------------------------------------------------------------------------------------------- understanding

/**
 * What «100 %» means for this user, as THEY set it (or as the science package derived it): never chosen here.
 * Used only to turn a percentage target into a concrete pace, power or heart rate.
 */
export type ReferenceValues = Readonly<{
  /** Seconds per km of 100 % pace. A percentage of pace is a percentage of the SPEED: 105 % is faster. */
  paceSecondsPerKm?: number;
  ftpWatts?: number;
  /** Beats per minute of 100 % hr. */
  hrBpm?: number;
}>;

export type ExplainOptions = ScriptTimeOptions &
  Readonly<{
    references?: ReferenceValues;
    /**
     * Which intervals count as recovery. Without it only rests are recovery: deciding that, say, Z1 is recovery is
     * the caller's choice, never a guess made here.
     */
    isRecovery?: (step: IntervalStep) => boolean;
  }>;

/** A time that may be partly unknown: `seconds` is `null` unless every piece is known; `knownSeconds` sums the known ones. */
export type TimeTotal = Readonly<{ seconds: number | null; knownSeconds: number }>;

export type IntensityClass =
  | Readonly<{ kind: "zone"; zone: number }>
  | Readonly<{ kind: "percent"; of: "ftp" | "pace" | "hr"; percent: number; from?: number }>
  | Readonly<{ kind: "rpe"; rpe: number }>
  /** An interval with no target. */
  | Readonly<{ kind: "untargeted" }>
  | Readonly<{ kind: "strength" }>
  | Readonly<{ kind: "rest" }>
  /** EMOM minutes (not rest) and AMRAP time: one block of work, not split by exercise. */
  | Readonly<{ kind: "emom" }>
  | Readonly<{ kind: "amrap" }>;

export type IntensityTime = Readonly<{ intensity: IntensityClass; time: TimeTotal }>;

export type TimeSummary = Readonly<{
  total: TimeTotal;
  work: TimeTotal;
  recovery: TimeTotal;
  /** In order of first appearance. */
  byIntensity: readonly IntensityTime[];
}>;

export type WorkoutPhase = "warmup" | "main" | "cooldown";

export type PhaseExplanation = Readonly<{ phase: WorkoutPhase; paths: readonly StepPath[]; summary: TimeSummary }>;

export type BlockExplanation = Readonly<{
  path: StepPath;
  kind: BlockStep["kind"];
  /** Repetitions, rounds, or minutes for EMOM/AMRAP. */
  count: number;
  /** How many times the whole block runs, because of the blocks around it. */
  executions: number;
  /** One run of the block, its own count included. */
  summary: TimeSummary;
}>;

export type ConcreteTarget =
  | Readonly<{ of: "pace"; secondsPerKm: number; fromSecondsPerKm?: number }>
  | Readonly<{ of: "ftp"; watts: number; fromWatts?: number }>
  | Readonly<{ of: "hr"; bpm: number; fromBpm?: number }>;

export type StepExplanation = Readonly<{
  path: StepPath;
  /** Times the step is done; `null` inside an AMRAP (as many as you can). EMOM steps: the minutes given to them. */
  executions: number | null;
  /** Time of one execution (a strength step: all its sets with their rests); `null` when unknown. */
  secondsEach: number | null;
  /** The percentage target as pace, power or heart rate, when the caller gave the matching reference. */
  concrete?: ConcreteTarget;
}>;

export type UnknownReason =
  /** A distance with no `secondsPerKm`. */
  | "distance-without-pace"
  /** Sets of reps with no `secondsPerRep`. */
  | "reps-without-rep-time"
  /** Sets with no rest written and no `defaultRestSeconds`. */
  | "set-rest-unset";

export type UnknownPiece = Readonly<{ path: StepPath; reason: UnknownReason }>;

export type WorkoutExplanation = Readonly<{
  summary: TimeSummary;
  /**
   * Warm-up and cool-down are recognised ONLY from labels (warm-up, warmup, riscaldamento / cool-down, cooldown,
   * defaticamento) on the leading and trailing top-level steps; everything else is the main part. Never guessed from
   * intensity. A phase with no steps is not listed.
   */
  phases: readonly PhaseExplanation[];
  /** Every block, in script order. */
  blocks: readonly BlockExplanation[];
  /** Every step that is not a block (and the direct steps of an EMOM or AMRAP), in script order. */
  steps: readonly StepExplanation[];
  counts: Readonly<{
    /** Interval executions, AMRAP contents excluded. */
    intervals: number;
    /** Strength sets, AMRAP contents excluded; an EMOM minute of a strength step counts its sets. */
    sets: number;
    /** Runs of the bodies of repeats and circuits (`3x (4x (...))` counts 3 + 12). */
    rounds: number;
  }>;
  unknown: readonly UnknownPiece[];
}>;

const WARMUP_WORDS = ["warm up", "warmup", "riscaldamento"] as const;
const COOLDOWN_WORDS = ["cool down", "cooldown", "defaticamento"] as const;

function normalLabel(label: string): string {
  return label.toLowerCase().replaceAll("-", " ").split(/\s+/).filter((w) => w !== "").join(" ");
}

function labelled(label: string | undefined, words: readonly string[]): boolean {
  if (label === undefined) return false;
  const text = normalLabel(label);
  return words.some((w) => text === w || text.startsWith(`${w} `));
}

type Mark = "warmup" | "cooldown" | "neutral" | "other";

/** A top-level step is warm-up (cool-down) when every interval in it carries that label and its other steps are rests. */
function markOf(step: Step): Mark {
  const leaves: Step[] = [];
  const collect = (s: Step): void => {
    if (isBlock(s)) s.steps.forEach(collect);
    else leaves.push(s);
  };
  collect(step);
  const intervals = leaves.filter((s): s is IntervalStep => s.kind === "interval");
  if (leaves.some((s) => s.kind === "strength") || (step.kind !== "repeat" && isBlock(step))) return "other";
  if (intervals.length === 0) return "neutral";
  if (intervals.every((s) => labelled(s.label, WARMUP_WORDS))) return "warmup";
  if (intervals.every((s) => labelled(s.label, COOLDOWN_WORDS))) return "cooldown";
  return "other";
}

function phasesOf(steps: readonly Step[]): WorkoutPhase[] {
  const marks = steps.map(markOf);
  let warmEnd = 0;
  for (let i = 0; i < marks.length && (marks[i] === "warmup" || marks[i] === "neutral"); i++) if (marks[i] === "warmup") warmEnd = i + 1;
  let coolStart = marks.length;
  for (let i = marks.length - 1; i >= warmEnd && (marks[i] === "cooldown" || marks[i] === "neutral"); i--) if (marks[i] === "cooldown") coolStart = i;
  return marks.map((_, i) => (i < warmEnd ? "warmup" : i >= coolStart ? "cooldown" : "main"));
}

function intensityOf(step: IntervalStep): IntensityClass {
  const t = step.target;
  if (t === undefined) return { kind: "untargeted" };
  if ("zone" in t) return { kind: "zone", zone: t.zone };
  if ("rpe" in t) return { kind: "rpe", rpe: t.rpe };
  return { kind: "percent", of: t.of, percent: t.percent, ...(step.ramp !== undefined ? { from: step.ramp.from } : {}) };
}

function intensityKey(c: IntensityClass): string {
  switch (c.kind) {
    case "zone":
      return `zone:${c.zone}`;
    case "rpe":
      return `rpe:${c.rpe}`;
    case "percent":
      return `${c.of}:${c.from === undefined ? "" : `${c.from}-`}${c.percent}`;
    default:
      return c.kind;
  }
}

function concreteOf(step: IntervalStep, refs: ReferenceValues | undefined): ConcreteTarget | undefined {
  const t = step.target;
  if (refs === undefined || t === undefined || !("percent" in t)) return undefined;
  const from = step.ramp?.from;
  if (t.of === "pace") {
    const ref = refs.paceSecondsPerKm;
    if (ref === undefined) return undefined;
    // Percent of speed: time per km is the reference divided by the fraction.
    return { of: "pace", secondsPerKm: (ref * 100) / t.percent, ...(from !== undefined ? { fromSecondsPerKm: (ref * 100) / from } : {}) };
  }
  if (t.of === "ftp") {
    const ref = refs.ftpWatts;
    if (ref === undefined) return undefined;
    return { of: "ftp", watts: (ref * t.percent) / 100, ...(from !== undefined ? { fromWatts: (ref * from) / 100 } : {}) };
  }
  const ref = refs.hrBpm;
  if (ref === undefined) return undefined;
  return { of: "hr", bpm: (ref * t.percent) / 100, ...(from !== undefined ? { fromBpm: (ref * from) / 100 } : {}) };
}

class TimeAcc {
  seconds = 0;
  exact = true;
  add(seconds: number | null): void {
    if (seconds === null) this.exact = false;
    else this.seconds += seconds;
  }
  done(): TimeTotal {
    return { seconds: this.exact ? this.seconds : null, knownSeconds: this.seconds };
  }
}

class SummaryAcc {
  readonly total = new TimeAcc();
  readonly work = new TimeAcc();
  readonly recovery = new TimeAcc();
  readonly byKey = new Map<string, { intensity: IntensityClass; time: TimeAcc }>();
  constructor(readonly base: number) {}
  add(intensity: IntensityClass, recovery: boolean, seconds: number | null): void {
    this.total.add(seconds);
    (recovery ? this.recovery : this.work).add(seconds);
    const key = intensityKey(intensity);
    let entry = this.byKey.get(key);
    if (entry === undefined) {
      entry = { intensity, time: new TimeAcc() };
      this.byKey.set(key, entry);
    }
    entry.time.add(seconds);
  }
  done(): TimeSummary {
    return {
      total: this.total.done(),
      work: this.work.done(),
      recovery: this.recovery.done(),
      byIntensity: [...this.byKey.values()].map((e) => ({ intensity: e.intensity, time: e.time.done() })),
    };
  }
}

/**
 * The understanding of a workout, as data for the interface to word: totals, phases, blocks, time by intensity, work
 * against recovery, counts, and every piece whose time is unknown (with why). Unknown time is `null`, never 0.
 * The totals equal `workoutDuration` (same options); the per-step times use the same rules as `previewBars`.
 */
export function explainWorkout(workout: Workout, options: ExplainOptions = {}): WorkoutExplanation {
  const whole = new SummaryAcc(1);
  const phases = phasesOf(workout.steps);
  const phaseAcc = new Map<WorkoutPhase, { acc: SummaryAcc; paths: StepPath[] }>();
  const blocks: { path: StepPath; kind: BlockStep["kind"]; count: number; executions: number; acc: SummaryAcc }[] = [];
  const steps: StepExplanation[] = [];
  const unknown: UnknownPiece[] = [];
  const counts = { intervals: 0, sets: 0, rounds: 0 };

  type Sink = SummaryAcc;
  const emit = (sinks: readonly Sink[], multiplier: number, intensity: IntensityClass, recovery: boolean, each: number | null): void => {
    for (const sink of sinks) sink.add(intensity, recovery, each === null ? null : each * (multiplier / sink.base));
  };

  const leaf = (step: Step, path: StepPath, multiplier: number | null, sinks: readonly Sink[]): void => {
    switch (step.kind) {
      case "interval": {
        const each = intervalSeconds(step, options);
        if (multiplier !== null) {
          if (each === null) unknown.push({ path, reason: "distance-without-pace" });
          emit(sinks, multiplier, intensityOf(step), options.isRecovery?.(step) ?? false, each);
          counts.intervals += multiplier;
        }
        const concrete = concreteOf(step, options.references);
        steps.push({ path, executions: multiplier, secondsEach: each, ...(concrete !== undefined ? { concrete } : {}) });
        return;
      }
      case "rest":
        if (multiplier !== null) emit(sinks, multiplier, { kind: "rest" }, true, step.seconds);
        steps.push({ path, executions: multiplier, secondsEach: step.seconds });
        return;
      case "strength": {
        const work = setWorkSeconds(step, options);
        const rest = step.restSeconds ?? options.defaultRestSeconds ?? null;
        if (multiplier !== null) {
          if (work === null) unknown.push({ path, reason: "reps-without-rep-time" });
          if (rest === null) unknown.push({ path, reason: "set-rest-unset" });
          emit(sinks, multiplier, { kind: "strength" }, false, work === null ? null : work * step.sets);
          emit(sinks, multiplier, { kind: "rest" }, true, rest === null ? null : rest * step.sets);
          counts.sets += multiplier * step.sets;
        }
        steps.push({ path, executions: multiplier, secondsEach: work === null || rest === null ? null : step.sets * (work + rest) });
        return;
      }
      default:
        // Blocks are walked, never treated as leaves.
        return;
    }
  };

  const walk = (list: readonly Step[], parent: StepPath, multiplier: number, sinks: readonly Sink[]): void => {
    list.forEach((step, index) => {
      const path = [...parent, index];
      let here = sinks;
      if (parent.length === 0) {
        const phase = phases[index] ?? "main";
        let p = phaseAcc.get(phase);
        if (p === undefined) {
          p = { acc: new SummaryAcc(1), paths: [] };
          phaseAcc.set(phase, p);
        }
        p.paths.push(path);
        here = [...sinks, p.acc];
      }
      if (!isBlock(step)) {
        leaf(step, path, multiplier, here);
        return;
      }
      const count = step.kind === "repeat" ? step.times : step.kind === "circuit" ? step.rounds : step.minutes;
      const acc = new SummaryAcc(multiplier);
      blocks.push({ path, kind: step.kind, count, executions: multiplier, acc });
      const inside = [...here, acc];
      if (step.kind === "repeat" || step.kind === "circuit") {
        counts.rounds += multiplier * count;
        walk(step.steps, path, multiplier * count, inside);
      } else if (step.kind === "amrap") {
        emit(inside, multiplier, { kind: "amrap" }, false, step.minutes * 60);
        step.steps.forEach((inner, i) => (isBlock(inner) ? steps.push({ path: [...path, i], executions: null, secondsEach: null }) : leaf(inner, [...path, i], null, [])));
      } else {
        // EMOM: minute m does step m mod n, so step i gets every n-th minute starting at minute i.
        const n = step.steps.length;
        const extra = step.minutes % n;
        const perStep = (step.minutes - extra) / n;
        step.steps.forEach((inner, i) => {
          const minutes = perStep + (i < extra ? 1 : 0);
          const rest = inner.kind === "rest";
          emit(inside, multiplier, rest ? { kind: "rest" } : { kind: "emom" }, rest, minutes * 60);
          const runs = minutes * multiplier;
          if (inner.kind === "interval") counts.intervals += runs;
          if (inner.kind === "strength") counts.sets += runs * inner.sets;
          steps.push({ path: [...path, i], executions: runs, secondsEach: 60 });
        });
      }
    });
  };
  walk(workout.steps, [], 1, [whole]);

  const order: readonly WorkoutPhase[] = ["warmup", "main", "cooldown"];
  return {
    summary: whole.done(),
    phases: order.flatMap((phase) => {
      const p = phaseAcc.get(phase);
      return p === undefined ? [] : [{ phase, paths: p.paths, summary: p.acc.done() }];
    }),
    blocks: blocks.map((b) => ({ path: b.path, kind: b.kind, count: b.count, executions: b.executions, summary: b.acc.done() })),
    steps,
    counts,
    unknown,
  };
}
