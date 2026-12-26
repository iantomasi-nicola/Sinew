import {
  duplicateStep,
  explainWorkout,
  insertStep,
  moveStep,
  parseScript,
  previewBars,
  removeStep,
  scaleWorkout,
  setBlockCount,
  setIntensity,
  setStepLength,
  setStrength,
  stepAt,
  unwrapRepeat,
  workoutDuration,
  workoutToScript,
  wrapInRepeat,
  err,
  ok,
  type EditError,
  type ExplainOptions,
  type Intensity,
  type IntervalDuration,
  type ParseIssue,
  type PreviewBar,
  type StrengthPatch,
  type Result,
  type ScriptTimeOptions,
  type Step,
  type StepPath,
  type Workout,
  type WorkoutDuration,
  type WorkoutExplanation,
  type Zone,
} from "@sinew/domain";

/*
  The pure half of the script editor screen. The TEXT is the single source of truth: every structured edit parses the text, applies ONE
  operation of the domain (`workoutedit`), and writes the canonical text back, so the parser stays the only judge of what a valid script is.
  Nothing here decides a physiological number: the reference values (what «100 %» is) are the user's own and are only passed through.
*/

/** The user's own reference values and time assumptions; every one is optional and never invented. */
export interface References {
  /** Seconds per km at 100 % pace (a percentage of pace is a percentage of the SPEED). */
  readonly paceSecondsPerKm?: number;
  readonly ftpWatts?: number;
  readonly hrBpm?: number;
  /** Seconds per km used ONLY to give a time to a distance interval. */
  readonly distancePaceSecondsPerKm?: number;
  readonly secondsPerRep?: number;
  readonly defaultRestSeconds?: number;
}

/** The time options of the preview and of the explanation: only what the person declared. */
export function timeOptions(refs: References): ScriptTimeOptions {
  return {
    ...(refs.defaultRestSeconds === undefined ? {} : { defaultRestSeconds: refs.defaultRestSeconds }),
    ...(refs.secondsPerRep === undefined ? {} : { secondsPerRep: refs.secondsPerRep }),
    ...(refs.distancePaceSecondsPerKm === undefined ? {} : { secondsPerKm: refs.distancePaceSecondsPerKm }),
  };
}

export function explainOptions(refs: References): ExplainOptions {
  return {
    ...timeOptions(refs),
    references: {
      ...(refs.paceSecondsPerKm === undefined ? {} : { paceSecondsPerKm: refs.paceSecondsPerKm }),
      ...(refs.ftpWatts === undefined ? {} : { ftpWatts: refs.ftpWatts }),
      ...(refs.hrBpm === undefined ? {} : { hrBpm: refs.hrBpm }),
    },
  };
}

export type Analysis =
  | { readonly kind: "empty" }
  | { readonly kind: "invalid"; readonly issues: readonly ParseIssue[] }
  | {
      readonly kind: "ok";
      readonly workout: Workout;
      readonly bars: readonly PreviewBar[];
      readonly explanation: WorkoutExplanation;
      /** The length of the preview, with the person's assumptions. */
      readonly shown: WorkoutDuration;
      /** The length that is SAVED: exact only when every piece is written in the script (no assumption). */
      readonly saved: WorkoutDuration;
    };

/** Reads a script: nothing (blank), the problems of the parser, or the workout with its preview and its explanation. */
export function analyse(text: string, refs: References): Analysis {
  if (text.trim() === "") return { kind: "empty" };
  const parsed = parseScript(text);
  if (!parsed.ok) return { kind: "invalid", issues: parsed.error };
  const options = timeOptions(refs);
  return {
    kind: "ok",
    workout: parsed.value,
    bars: previewBars(parsed.value, options),
    explanation: explainWorkout(parsed.value, explainOptions(refs)),
    shown: workoutDuration(parsed.value, options),
    saved: workoutDuration(parsed.value),
  };
}

/** The duration to store with the workout: the whole script's time when it is exact with no assumption, otherwise unknown (never 0). */
export function savedDuration(analysis: Analysis): number | undefined {
  return analysis.kind === "ok" && analysis.saved.exact && analysis.saved.seconds > 0 ? analysis.saved.seconds : undefined;
}

// ---------------------------------------------------------------------------------------------------- structured edits

export type StepOp =
  | { readonly kind: "move"; readonly path: StepPath; readonly direction: "up" | "down" }
  | { readonly kind: "duplicate"; readonly path: StepPath }
  | { readonly kind: "remove"; readonly path: StepPath }
  | { readonly kind: "length"; readonly path: StepPath; readonly length: IntervalDuration }
  | { readonly kind: "intensity"; readonly path: StepPath; readonly intensity: Intensity | null }
  | { readonly kind: "count"; readonly path: StepPath; readonly count: number }
  | { readonly kind: "wrap"; readonly path: StepPath; readonly times: number }
  | { readonly kind: "unwrap"; readonly path: StepPath }
  | { readonly kind: "insert"; readonly at: StepPath; readonly step: Step }
  | { readonly kind: "strength"; readonly path: StepPath; readonly patch: StrengthPatch }
  /** Every time of the script by `factor`, to the nearest `roundSeconds` (and distances to `roundMeters`); strength, EMOM and AMRAP stay as prescribed. */
  | { readonly kind: "scale"; readonly factor: number; readonly roundSeconds: number; readonly roundMeters?: number }
  /** A step of a block goes out of it, to the place right after the block. */
  | { readonly kind: "out"; readonly path: StepPath };

function run(workout: Workout, op: StepOp): Result<Workout, EditError> {
  switch (op.kind) {
    case "move": {
      const parent = op.path.slice(0, -1);
      const index = op.path[op.path.length - 1] ?? 0;
      // The target is an insertion point of the list BEFORE the move: one before the step, or two after it (it leaves its own place first).
      const to = [...parent, op.direction === "up" ? index - 1 : index + 2];
      return moveStep(workout, op.path, to);
    }
    case "duplicate":
      return duplicateStep(workout, op.path);
    case "remove":
      return removeStep(workout, op.path);
    case "length":
      return setStepLength(workout, op.path, op.length);
    case "intensity":
      return setIntensity(workout, op.path, op.intensity);
    case "count":
      return setBlockCount(workout, op.path, op.count);
    case "wrap":
      return wrapInRepeat(workout, op.path, 1, op.times);
    case "unwrap":
      return unwrapRepeat(workout, op.path);
    case "insert":
      return insertStep(workout, op.at, op.step);
    case "strength":
      return setStrength(workout, op.path, op.patch);
    case "scale":
      return scaleWorkout(workout, op.factor, { roundSeconds: op.roundSeconds, ...(op.roundMeters === undefined ? {} : { roundMeters: op.roundMeters }) });
    case "out": {
      // Only a step inside a block has a block to leave; at the top level there is nowhere «out» to go.
      if (op.path.length < 2) return err({ code: "invalid-path", detail: `${op.path.join(".")} is not inside a block` });
      const block = op.path.slice(0, -1);
      return moveStep(workout, op.path, [...block.slice(0, -1), (block[block.length - 1] ?? 0) + 1]);
    }
  }
}

export type OpError = { readonly kind: "script"; readonly issue: ParseIssue } | { readonly kind: "edit"; readonly error: EditError };

/** Applies one operation to the script text and returns the canonical new text. A script with errors is refused with its first problem. */
export function applyOp(text: string, op: StepOp): Result<string, OpError> {
  const parsed = parseScript(text);
  if (!parsed.ok) return err({ kind: "script", issue: parsed.error[0] ?? { line: 1, column: 1, message: "invalid script" } });
  const edited = run(parsed.value, op);
  if (!edited.ok) return err({ kind: "edit", error: edited.error });
  const printed = workoutToScript(edited.value);
  return printed.ok ? ok(printed.value) : err({ kind: "edit", error: printed.error });
}

/** The first line of a step as the script writes it; a block is its header (`3x (`) without the opening bracket. */
export function stepLine(text: string): string {
  const line = text.split("\n")[0] ?? "";
  return line.endsWith("(") ? line.slice(0, -1).trimEnd() : line;
}

export interface StepRow {
  readonly path: StepPath;
  readonly depth: number;
  readonly step: Step;
  /** How many steps the list this one is in holds, and its place: for «move up» and «move down». */
  readonly siblings: number;
  readonly index: number;
}

/** Every step in script order, with its place in the tree. */
export function stepRows(workout: Workout): readonly StepRow[] {
  const rows: StepRow[] = [];
  const walk = (steps: readonly Step[], parent: StepPath): void => {
    steps.forEach((step, index) => {
      const path = [...parent, index];
      rows.push({ path, depth: parent.length, step, siblings: steps.length, index });
      if (step.kind === "repeat" || step.kind === "circuit" || step.kind === "emom" || step.kind === "amrap") walk(step.steps, path);
    });
  };
  walk(workout.steps, []);
  return rows;
}

export const stepAtPath = stepAt;

// ---------------------------------------------------------------------------------------------------- new steps

export type NewStep =
  | { readonly kind: "interval"; readonly seconds: number; readonly zone: Zone | null }
  | { readonly kind: "rest"; readonly seconds: number }
  | { readonly kind: "strength"; readonly exercise: string; readonly sets: number; readonly reps: number };

export function stepOf(input: NewStep): Step {
  switch (input.kind) {
    case "interval":
      return { kind: "interval", duration: { seconds: input.seconds }, ...(input.zone === null ? {} : { target: { zone: input.zone } }) };
    case "rest":
      return { kind: "rest", seconds: input.seconds };
    case "strength":
      return { kind: "strength", exercise: input.exercise.trim(), sets: input.sets, reps: input.reps };
  }
}

// ---------------------------------------------------------------------------------------------------- writing numbers

/** «4:30» or «270» (seconds) to seconds; `null` for anything else. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  const parts = t.split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d{1,5}$/.test(p))) return null;
  let total = 0;
  for (const p of parts) total = total * 60 + Number(p);
  return total;
}

/** A positive whole or decimal number («12», «12,5»); `null` for anything else. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function clock(seconds: number): string {
  const total = Math.round(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${String(h)}:${pad(m)}:${pad(s)}` : `${String(m)}:${pad(s)}`;
}

/** The example a new script of a sport starts from: a plain, editable text, not a prescription. */
export const EXAMPLES: Readonly<Record<"endurance" | "strength", string>> = {
  endurance: '# Intervalli\n10m Z1 "riscaldamento"\n5x (3m Z4, 2m Z1)\n5m Z1 "defaticamento"\n',
  strength: "# Forza\n3x8 Pull-up +10kg rir 2 rest 90s\n3x12 Push-up rest 60s\n3x30s Plank rest 45s\n",
};
