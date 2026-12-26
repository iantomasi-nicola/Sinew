import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { buildIcuUpdate, icuDescriptionToWorkout, workoutToIcuDescription } from "./intervalsicu";
import type { Result } from "./result";
import { MAX_PREVIEW_BARS, parseScript, previewBars, printScript, workoutDuration, type IntervalStep, type Step, type Workout, type Zone } from "./script";
import { changeWorkout, createPlannedWorkout, queueForSend, type PlannedWorkout } from "./trainingplan";
import {
  duplicateStep,
  explainWorkout,
  insertStep,
  isWithin,
  movedPath,
  moveStep,
  pathKey,
  previewSegmentAt,
  removeStep,
  scaleWorkout,
  setBlockCount,
  setIntensity,
  setStepLength,
  setStrength,
  stepAt,
  stepPaths,
  unwrapRepeat,
  workoutToScript,
  wrapInRepeat,
  type EditError,
  type Intensity,
  type StepPath,
} from "./workoutedit";

// Synthetic fixtures only.

const value = <T, E>(r: Result<T, E>): T => {
  if (!r.ok) throw new Error(`unexpected error: ${JSON.stringify(r.error)}`);
  return r.value;
};
const codeOf = <T>(r: Result<T, EditError>): string => {
  if (r.ok) throw new Error("expected an error");
  return r.error.code;
};
const parsed = (text: string): Workout => value(parseScript(text));
/** Equal up to floating-point rounding: sums of the same pieces in another order differ in the last bits. */
const expectClose = (actual: number, expected: number): void => {
  const size = expected < 0 ? -expected : expected;
  const gap = actual - expected;
  expect(gap < 0 ? -gap : gap).toBeLessThanOrEqual(1e-12 * (size > 1 ? size : 1));
};
const text = (w: Workout): string => printScript(w).trim();

function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v);
    Object.freeze(x);
  }
  return x;
}

const TEMPO = (): Workout => deepFreeze(parsed('10m Z1 "warm-up"\n5x (3m 95% pace, 2m Z1)\nrest 1m\n5m Z1 "cool-down"'));

// ------------------------------------------------------------------------------------------- addressing

describe("addressing", () => {
  it("lists every step in script order with a stable path", () => {
    const w = TEMPO();
    expect(stepPaths(w)).toEqual([[0], [1], [1, 0], [1, 1], [2], [3]]);
    expect(stepAt(w, [1, 0])).toEqual({ kind: "interval", duration: { seconds: 180 }, target: { percent: 95, of: "pace" } });
    expect(stepAt(w, [1])?.kind).toBe("repeat");
    for (const bad of [[], [9], [0, 0], [1, 2], [-1], [0.5]] as StepPath[]) expect(stepAt(w, bad)).toBeUndefined();
    expect(pathKey([1, 0])).toBe("1.0");
    expect(isWithin([1, 0], [1])).toBe(true);
    expect(isWithin([1], [1, 0])).toBe(false);
    expect(isWithin([2], [1])).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------- edits

describe("structural edits", () => {
  it("inserts, removes and duplicates without touching the input", () => {
    const w = TEMPO();
    const before = printScript(w);
    expect(text(value(insertStep(w, [1, 2], { kind: "rest", seconds: 30 })))).toContain("2m Z1\n  rest 30s\n)");
    expect(text(value(insertStep(w, [4], { kind: "rest", seconds: 30 })))).toMatch(/rest 30s$/);
    expect(text(value(removeStep(w, [2])))).not.toContain("rest 1m");
    expect(value(duplicateStep(w, [1, 0])).steps[1]).toEqual({ kind: "repeat", times: 5, steps: [stepAt(w, [1, 0]), stepAt(w, [1, 0]), stepAt(w, [1, 1])] });
    expect(printScript(w)).toBe(before);
  });

  it("refuses bad paths and empty results", () => {
    const w = TEMPO();
    expect(codeOf(insertStep(w, [5], { kind: "rest", seconds: 30 }))).toBe("invalid-path");
    expect(codeOf(insertStep(w, [0, 0], { kind: "rest", seconds: 30 }))).toBe("invalid-path");
    expect(codeOf(insertStep(w, [], { kind: "rest", seconds: 30 }))).toBe("invalid-path");
    expect(codeOf(removeStep(w, [7]))).toBe("invalid-path");
    const one = parsed("2x (1m Z5)");
    expect(codeOf(removeStep(one, [0, 0]))).toBe("empty-block");
    expect(codeOf(removeStep(one, [0]))).toBe("empty-workout");
  });

  it("moves a step anywhere, also into and out of blocks", () => {
    const w = TEMPO();
    // Out of the repeat to the end.
    const out = value(moveStep(w, [1, 1], [4]));
    expect(text(out)).toBe('10m Z1 "warm-up"\n5x (\n  3m 95% pace\n)\nrest 1m\n5m Z1 "cool-down"\n2m Z1');
    // Into the repeat, at its start.
    const into = value(moveStep(w, [2], [1, 0]));
    expect(stepAt(into, [1, 0])).toEqual({ kind: "rest", seconds: 60 });
    // Forward in the same list: the position is read before the move.
    expect(stepAt(value(moveStep(w, [0], [3])), [2])).toEqual(stepAt(w, [0]));
    expect(movedPath([0], [3])).toEqual([2]);
    expect(movedPath([0], [2, 1])).toEqual([1, 1]);
    expect(movedPath([1, 0], [0])).toEqual([0]);
    // Its own place is a no-op.
    expect(value(moveStep(w, [2], [2]))).toEqual(w);
    expect(value(moveStep(w, [2], [3]))).toEqual(w);
    expect(codeOf(moveStep(w, [1], [1, 1]))).toBe("into-itself");
    expect(codeOf(moveStep(parsed("2x (1m Z5)\n1m Z1"), [0, 0], [1]))).toBe("empty-block");
  });

  it("wraps steps in a repeat and unwraps it", () => {
    const w = parsed("1m Z5\n1m Z1\n10m Z2");
    const wrapped = value(wrapInRepeat(w, [0], 2, 6));
    expect(text(wrapped)).toBe("6x (\n  1m Z5\n  1m Z1\n)\n10m Z2");
    expect(value(unwrapRepeat(wrapped, [0]))).toEqual(w);
    expect(codeOf(wrapInRepeat(w, [2], 2, 3))).toBe("invalid-path");
    expect(codeOf(wrapInRepeat(w, [0], 0, 3))).toBe("invalid-value");
    expect(codeOf(wrapInRepeat(w, [0], 1, 0))).toBe("invalid-value");
    expect(codeOf(unwrapRepeat(w, [0]))).toBe("wrong-kind");
    expect(codeOf(unwrapRepeat(parsed("emom 10m (1x5 Pull-up)"), [0]))).toBe("wrong-kind");
  });

  it("enforces the parser's limits: count range, depth and total repetitions", () => {
    const w = parsed("2x (1m Z5)");
    expect(codeOf(wrapInRepeat(w, [0], 1, 1001))).toBe("invalid-workout");
    expect(codeOf(wrapInRepeat(parsed("100x (100x (1m Z1))"), [0], 1, 2))).toBe("invalid-workout");
    let deep: Workout = parsed("1m Z1");
    for (let i = 0; i < 8; i++) deep = value(wrapInRepeat(deep, [0], 1, 1));
    const tooDeep = wrapInRepeat(deep, [0], 1, 1);
    expect(codeOf(tooDeep)).toBe("invalid-workout");
    expect(tooDeep.ok ? "" : tooDeep.error.detail).toMatch(/nested too deeply/);
  });

  it("changes the count of any block", () => {
    const w = parsed("3x (1m Z5)\ncircuit 2x (1x10 Push-up)\nemom 10m (1x3 Pull-up)\namrap 12m (1x5 Dip)");
    const changed = [0, 1, 2, 3].reduce((acc, i) => value(setBlockCount(acc, [i], 4)), w);
    expect(text(changed)).toMatch(/^4x \(.*circuit 4x \(.*emom 4m \(.*amrap 4m \(/s);
    expect(codeOf(setBlockCount(w, [0, 0], 4))).toBe("wrong-kind");
    expect(codeOf(setBlockCount(w, [2], 601))).toBe("invalid-workout");
    expect(codeOf(setBlockCount(w, [0], 1.5))).toBe("invalid-workout");
  });
});

describe("value edits", () => {
  it("changes length of intervals and rests", () => {
    const w = TEMPO();
    expect(stepAt(value(setStepLength(w, [1, 0], { meters: 1000 })), [1, 0])).toMatchObject({ duration: { meters: 1000 } });
    expect(stepAt(value(setStepLength(w, [2], { seconds: 90 })), [2])).toEqual({ kind: "rest", seconds: 90 });
    expect(codeOf(setStepLength(w, [2], { meters: 400 }))).toBe("invalid-value");
    expect(codeOf(setStepLength(w, [1], { seconds: 60 }))).toBe("wrong-kind");
    expect(codeOf(setStepLength(w, [0], { seconds: 0 }))).toBe("invalid-workout");
    expect(codeOf(setStepLength(w, [0], { seconds: 86401 }))).toBe("invalid-workout");
    expect(codeOf(setStepLength(w, [0], { seconds: 1.5 }))).toBe("invalid-workout");
    expect(codeOf(setStepLength(w, [0], { meters: 1000001 }))).toBe("invalid-workout");
  });

  it("changes the intensity with the parser's rules and keeps the label", () => {
    const w = TEMPO();
    const zone = value(setIntensity(w, [0], { target: { zone: 2 } }));
    expect(stepAt(zone, [0])).toEqual({ kind: "interval", label: "warm-up", duration: { seconds: 600 }, target: { zone: 2 } });
    const ramp = value(setIntensity(w, [0], { target: { percent: 80, of: "ftp" }, ramp: { from: 60, to: 80 } }));
    expect(text(ramp)).toMatch(/^10m 60-80% ftp "warm-up"/);
    expect(stepAt(value(setIntensity(ramp, [0], { target: { rpe: 6.5 } })), [0])).toEqual({ kind: "interval", label: "warm-up", duration: { seconds: 600 }, target: { rpe: 6.5 } });
    expect(stepAt(value(setIntensity(ramp, [0], null)), [0])).toEqual({ kind: "interval", label: "warm-up", duration: { seconds: 600 } });
    const bad: Intensity[] = [
      { target: { zone: 8 as Zone } },
      { target: { zone: 2.5 as Zone } },
      { target: { rpe: 11 } },
      { target: { rpe: 0 } },
      { target: { percent: 501, of: "pace" } },
      { target: { percent: 0, of: "hr" } },
      { target: { percent: 95.123, of: "pace" } },
    ];
    for (const b of bad) expect(codeOf(setIntensity(w, [0], b))).toBe("invalid-workout");
    expect(codeOf(setIntensity(w, [0], { target: { zone: 3 }, ramp: { from: 1, to: 3 } }))).toBe("invalid-value");
    expect(codeOf(setIntensity(w, [0], { target: { percent: 90, of: "ftp" }, ramp: { from: 60, to: 80 } }))).toBe("invalid-value");
    expect(codeOf(setIntensity(w, [2], { target: { zone: 1 } }))).toBe("wrong-kind");
  });

  it("edits the sets, reps, load, rest and RIR of a strength step, keeping the rest of it (SNW-444)", () => {
    const w = parsed("3x8 Squat 60kg rest 90s rir 2 \"slow\"\n10m Z1");
    const set = (patch: Parameters<typeof setStrength>[2]) => stepAt(value(setStrength(w, [0], patch)), [0]);
    expect(set({ sets: 5 })).toMatchObject({ kind: "strength", exercise: "Squat", sets: 5, reps: 8, load: { kg: 60 }, restSeconds: 90, rir: 2, notes: "slow" });
    expect(set({ reps: 5, load: { kg: 82.5 }, restSeconds: 120 })).toMatchObject({ sets: 3, reps: 5, load: { kg: 82.5 }, restSeconds: 120 });
    expect(set({ reps: { seconds: 45 } })).toMatchObject({ reps: { seconds: 45 } });
    // null removes an optional part; absent leaves it.
    const bare = set({ load: null, restSeconds: null, rir: null });
    expect(bare).not.toHaveProperty("load");
    expect(bare).not.toHaveProperty("restSeconds");
    expect(bare).not.toHaveProperty("rir");
    expect(bare).toMatchObject({ exercise: "Squat", sets: 3, reps: 8, notes: "slow" });
    expect(set({ load: { bodyweight: true } })).toMatchObject({ load: { bodyweight: true } });
    expect(text(value(setStrength(w, [0], { sets: 4, reps: 6 })))).toMatch(/^4x6 Squat \+60kg rir 2 rest 1m30s "slow"/);
  });

  it("refuses strength edits the parser would not read back, and on a step that is not strength", () => {
    const w = parsed("3x8 Squat 60kg\n10m Z1");
    for (const patch of [{ sets: 0 }, { sets: 1.5 }, { sets: 1001 }, { reps: 0 }, { reps: { seconds: 0 } }, { load: { kg: 1001 } }, { restSeconds: -5 }, { rir: 11 }])
      expect([JSON.stringify(patch), codeOf(setStrength(w, [0], patch))]).toEqual([JSON.stringify(patch), "invalid-workout"]);
    expect(codeOf(setStrength(w, [1], { sets: 2 }))).toBe("wrong-kind");
    expect(codeOf(setStrength(w, [5], { sets: 2 }))).toBe("invalid-path");
  });

  it("scales times by a factor with a declared rounding", () => {
    const w = parsed('10m Z1\n5x (3m 95% pace, 1m30s Z1)\nrest 45s\n2km Z2\n3x8 Pull-up rest 90s\nemom 10m (1x3 Pull-up)');
    const up = value(scaleWorkout(w, 1.1, { roundSeconds: 15 }));
    expect(text(up)).toBe("11m Z1\n5x (\n  3m15s 95% pace\n  1m45s Z1\n)\nrest 45s\n2km Z2\n3x8 Pull-up rest 1m30s\nemom 10m (\n  1x3 Pull-up\n)");
    const down = value(scaleWorkout(w, 0.5, { roundSeconds: 60, roundMeters: 100 }));
    // 45 s x 0.5 = 22.5 s rounds to 0 minutes: never below one unit.
    expect(text(down)).toMatch(/^5m Z1\n5x \(\n  2m 95% pace\n  1m Z1\n\)\nrest 1m\n1km Z2/);
    expect(value(scaleWorkout(w, 1, { roundSeconds: 1 }))).toEqual(w);
    for (const f of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(codeOf(scaleWorkout(w, f, { roundSeconds: 1 }))).toBe("invalid-value");
    expect(codeOf(scaleWorkout(w, 2, { roundSeconds: 0 }))).toBe("invalid-value");
    expect(codeOf(scaleWorkout(w, 2, { roundSeconds: 1, roundMeters: 2.5 }))).toBe("invalid-value");
    expect(codeOf(scaleWorkout(parsed("20h Z1"), 2, { roundSeconds: 1 }))).toBe("invalid-workout");
  });

  it("prints only workouts the parser reads back the same", () => {
    expect(value(workoutToScript(TEMPO()))).toBe(printScript(TEMPO()));
    expect(codeOf(workoutToScript({ steps: [] }))).toBe("empty-workout");
    expect(codeOf(workoutToScript({ steps: [{ kind: "rest", seconds: 0 }] }))).toBe("invalid-workout");
    expect(codeOf(workoutToScript({ steps: [{ kind: "interval", duration: { seconds: 60 }, label: "two\nlines" }] }))).toBe("invalid-workout");
    expect(codeOf(workoutToScript({ steps: [{ kind: "repeat", times: 2, steps: [] }] }))).toBe("invalid-workout");
  });
});

// ------------------------------------------------------------------------------------------- properties

const secondsArb = fc.integer({ min: 1, max: 86400 });
const zoneArb = fc.integer({ min: 1, max: 7 }).map((z) => z as Zone);
const decimalArb = (max: number): fc.Arbitrary<number> => fc.integer({ min: 1, max: max * 4 }).map((n) => n / 4);
const textArb = fc.string({ unit: "grapheme-ascii", maxLength: 20 });
const reserved = new Set(["bw", "rir", "rest", "emom", "amrap", "circuit"]);
const wordArb = fc.stringMatching(/^[A-Za-z][A-Za-z-]{0,9}$/).filter((w) => !reserved.has(w.toLowerCase()));

const targetArb = fc.oneof(
  zoneArb.map((zone): Intensity => ({ target: { zone } })),
  fc.tuple(decimalArb(500), fc.constantFrom("ftp", "pace", "hr" as const)).map(([percent, of]): Intensity => ({ target: { percent, of } })),
  fc.tuple(decimalArb(500), decimalArb(500), fc.constantFrom("ftp", "pace", "hr" as const)).map(([from, percent, of]): Intensity => ({ target: { percent, of }, ramp: { from, to: percent } })),
  fc.integer({ min: 1, max: 10 }).map((rpe): Intensity => ({ target: { rpe } })),
);
const lengthArb = fc.oneof(secondsArb.map((seconds) => ({ seconds })), fc.integer({ min: 1, max: 100000 }).map((meters) => ({ meters })));

const intervalArb: fc.Arbitrary<Step> = fc
  .tuple(lengthArb, fc.option(targetArb, { nil: undefined }), fc.option(textArb, { nil: undefined }))
  .map(([duration, intensity, label]): Step => ({
    kind: "interval",
    duration,
    ...(intensity !== undefined ? { target: intensity.target } : {}),
    ...(intensity?.ramp !== undefined ? { ramp: intensity.ramp } : {}),
    ...(label !== undefined ? { label } : {}),
  }));
const restArb: fc.Arbitrary<Step> = secondsArb.map((seconds) => ({ kind: "rest", seconds }));
const strengthArb: fc.Arbitrary<Step> = fc
  .tuple(wordArb, fc.integer({ min: 1, max: 10 }), fc.oneof(fc.integer({ min: 1, max: 30 }), secondsArb.map((seconds) => ({ seconds }))), fc.option(secondsArb, { nil: undefined }))
  .map(([exercise, sets, reps, restSeconds]): Step => ({ kind: "strength", exercise, sets, reps, ...(restSeconds !== undefined ? { restSeconds } : {}) }));
const leafArb = fc.oneof(intervalArb, restArb, strengthArb);

function stepArb(depth: number): fc.Arbitrary<Step> {
  if (depth <= 0) return leafArb;
  const inner = fc.array(stepArb(depth - 1), { minLength: 1, maxLength: 3 });
  return fc.oneof(
    leafArb,
    fc.tuple(fc.integer({ min: 1, max: 5 }), inner).map(([times, steps]): Step => ({ kind: "repeat", times, steps })),
    fc.tuple(fc.integer({ min: 1, max: 5 }), inner).map(([rounds, steps]): Step => ({ kind: "circuit", rounds, steps })),
    fc.tuple(fc.constantFrom("emom", "amrap" as const), fc.integer({ min: 1, max: 60 }), inner).map(([kind, minutes, steps]): Step => ({ kind, minutes, steps })),
  );
}
const workoutArb: fc.Arbitrary<Workout> = fc
  .tuple(fc.option(fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 -]{0,20}[A-Za-z0-9]$/), { nil: undefined }), fc.array(stepArb(3), { minLength: 1, maxLength: 4 }))
  .map(([title, steps]) => (title === undefined ? { steps } : { title, steps }));

/** An edit described by numbers, resolved against a workout's paths when applied. */
type Op =
  | Readonly<{ kind: "insert" | "remove" | "duplicate" | "unwrap"; at: number; step: Step }>
  | Readonly<{ kind: "move"; at: number; to: number; end: number }>
  | Readonly<{ kind: "wrap"; at: number; count: number; times: number }>
  | Readonly<{ kind: "count"; at: number; count: number }>
  | Readonly<{ kind: "length"; at: number; length: { seconds: number } | { meters: number } }>
  | Readonly<{ kind: "intensity"; at: number; intensity: Intensity | null }>
  | Readonly<{ kind: "scale"; factor: number; roundSeconds: number }>;

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constantFrom("insert", "remove", "duplicate", "unwrap" as const), at: fc.nat(), step: leafArb }),
  fc.record({ kind: fc.constant("move" as const), at: fc.nat(), to: fc.nat(), end: fc.nat({ max: 3 }) }),
  fc.record({ kind: fc.constant("wrap" as const), at: fc.nat(), count: fc.integer({ min: 1, max: 3 }), times: fc.integer({ min: 1, max: 6 }) }),
  fc.record({ kind: fc.constant("count" as const), at: fc.nat(), count: fc.integer({ min: 1, max: 8 }) }),
  fc.record({ kind: fc.constant("length" as const), at: fc.nat(), length: lengthArb }),
  fc.record({ kind: fc.constant("intensity" as const), at: fc.nat(), intensity: fc.option(targetArb, { nil: null }) }),
  fc.record({ kind: fc.constant("scale" as const), factor: fc.constantFrom(0.5, 0.9, 1.25, 2), roundSeconds: fc.constantFrom(1, 5, 15, 60) }),
);

function apply(w: Workout, op: Op): Result<Workout, EditError> {
  const paths = stepPaths(w);
  const path = paths[("at" in op ? op.at : 0) % paths.length] as StepPath;
  switch (op.kind) {
    case "insert":
      return insertStep(w, path, op.step);
    case "remove":
      return removeStep(w, path);
    case "duplicate":
      return duplicateStep(w, path);
    case "unwrap":
      return unwrapRepeat(w, path);
    case "move": {
      const to = paths[op.to % paths.length] as StepPath;
      // Sometimes the position just after the last step of that list.
      return moveStep(w, path, op.end === 0 ? [...to.slice(0, -1), (to[to.length - 1] as number) + 1] : to);
    }
    case "wrap":
      return wrapInRepeat(w, path, op.count, op.times);
    case "count":
      return setBlockCount(w, path, op.count);
    case "length":
      return setStepLength(w, path, op.length);
    case "intensity":
      return setIntensity(w, path, op.intensity);
    case "scale":
      return scaleWorkout(w, op.factor, { roundSeconds: op.roundSeconds });
  }
}

describe("edit properties", () => {
  it("never mutates the input, and every accepted result round-trips through print and parse", () => {
    fc.assert(
      fc.property(workoutArb, fc.array(opArb, { minLength: 1, maxLength: 4 }), (w, ops) => {
        let current = deepFreeze(w);
        for (const op of ops) {
          const snapshot = JSON.stringify(current);
          const r = apply(current, op);
          expect(JSON.stringify(current)).toBe(snapshot);
          if (!r.ok) continue;
          expect(parseScript(printScript(r.value))).toEqual({ ok: true, value: r.value });
          // edit ∘ print ∘ parse = edit
          const reread = value(parseScript(printScript(current)));
          expect(apply(reread, op)).toEqual(r);
          current = deepFreeze(r.value);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("puts a moved step where movedPath says", () => {
    fc.assert(
      fc.property(workoutArb, fc.nat(), fc.nat(), (w, a, b) => {
        const paths = stepPaths(w);
        const from = paths[a % paths.length] as StepPath;
        const to = paths[b % paths.length] as StepPath;
        const r = moveStep(w, from, to);
        if (!r.ok) return;
        const landed = movedPath(from, to);
        expect(landed).not.toBeNull();
        expect(stepAt(r.value, landed as StepPath)).toEqual(stepAt(w, from));
        expect(stepPaths(r.value)).toHaveLength(paths.length);
      }),
      { numRuns: 300 },
    );
  });
});

// ------------------------------------------------------------------------------------------- preview

describe("preview segments", () => {
  it("maps a step to its bars and a bar back to its step", () => {
    const w = TEMPO();
    const bars = previewBars(w);
    const sel = value(previewSegmentAt(w, [1, 0]));
    expect(sel.complete).toBe(true);
    expect(sel.segments).toHaveLength(5);
    expect(sel.segments[0]).toEqual({ firstBar: 1, lastBar: 1, startSeconds: 600, endSeconds: 780 });
    const block = value(previewSegmentAt(w, [1]));
    expect(block.segments).toEqual([{ firstBar: 1, lastBar: 10, startSeconds: 600, endSeconds: 2100 }]);
    expect(bars[3]?.path).toEqual([1, 0]);
    expect(codeOf(previewSegmentAt(w, [4]))).toBe("invalid-path");
    // A distance with no pace has no bar, so no segment.
    expect(value(previewSegmentAt(parsed("1km Z2\n1m Z1"), [0])).segments).toEqual([]);
    expect(value(previewSegmentAt(parsed("1km Z2\n1m Z1"), [0], { secondsPerKm: 300 })).segments).toHaveLength(1);
  });

  it("says when the preview was cut", () => {
    expect(value(previewSegmentAt(parsed("100x (100x (1m Z1))"), [0, 0, 0])).complete).toBe(false);
  });

  it("finds every bar in the segments of its own path", () => {
    fc.assert(
      fc.property(workoutArb, (w) => {
        const opts = { secondsPerRep: 3, defaultRestSeconds: 60, secondsPerKm: 300 };
        const bars = previewBars(w, opts);
        bars.slice(0, 50).forEach((bar, index) => {
          expect(stepAt(w, bar.path)).toBeDefined();
          const segs = value(previewSegmentAt(w, bar.path, opts)).segments;
          expect(segs.some((s) => s.firstBar <= index && index <= s.lastBar)).toBe(true);
        });
      }),
      { numRuns: 100 },
    );
    // Up to 200 bars per workout, each looked up in the segments of its path: slow on a busy machine.
  }, 30_000);
});

// ------------------------------------------------------------------------------------------- understanding

describe("explainWorkout", () => {
  it("splits warm-up, main part and cool-down only from labels", () => {
    const e = explainWorkout(TEMPO());
    expect(e.phases.map((p) => [p.phase, p.paths, p.summary.total.seconds])).toEqual([
      ["warmup", [[0]], 600],
      ["main", [[1], [2]], 1560],
      ["cooldown", [[3]], 300],
    ]);
    expect(e.summary.total).toEqual({ seconds: 2460, knownSeconds: 2460 });
    expect(e.summary.recovery.seconds).toBe(60);
    expect(e.summary.work.seconds).toBe(2400);
    expect(e.blocks).toEqual([{ path: [1], kind: "repeat", count: 5, executions: 1, summary: expect.objectContaining({ total: { seconds: 1500, knownSeconds: 1500 } }) }]);
    expect(e.counts).toEqual({ intervals: 12, sets: 0, rounds: 5 });
    // The same workout without labels: an easy first step is NOT taken for a warm-up.
    const bare = explainWorkout(parsed("10m Z1\n5x (3m 95% pace, 2m Z1)\n5m Z1"));
    expect(bare.phases.map((p) => p.phase)).toEqual(["main"]);
    // Italian labels, a repeat of labelled steps, and a rest between warm-up and work belonging to the main part.
    const italian = explainWorkout(parsed('2x (5m Z1 "Riscaldamento", 1m Z3 "riscaldamento allunghi")\nrest 2m\n20m Z3\n10m Z1 "Defaticamento"'));
    expect(italian.phases.map((p) => [p.phase, p.paths])).toEqual([
      ["warmup", [[0]]],
      ["main", [[1], [2]]],
      ["cooldown", [[3]]],
    ]);
  });

  it("gives time by intensity, and the caller decides what recovery is", () => {
    const w = TEMPO();
    const e = explainWorkout(w);
    expect(e.summary.byIntensity).toEqual([
      { intensity: { kind: "zone", zone: 1 }, time: { seconds: 600 + 600 + 300, knownSeconds: 1500 } },
      { intensity: { kind: "percent", of: "pace", percent: 95 }, time: { seconds: 900, knownSeconds: 900 } },
      { intensity: { kind: "rest" }, time: { seconds: 60, knownSeconds: 60 } },
    ]);
    const z1 = (s: IntervalStep): boolean => s.target !== undefined && "zone" in s.target && s.target.zone === 1;
    const own = explainWorkout(w, { isRecovery: z1 });
    expect(own.summary.work.seconds).toBe(900);
    expect(own.summary.recovery.seconds).toBe(1560);
  });

  it("says null, never 0, when a time is unknown, and why", () => {
    const e = explainWorkout(parsed("10m Z1\n6x (400mtr Z5, rest 1m)\n3x8 Pull-up"));
    expect(e.summary.total).toEqual({ seconds: null, knownSeconds: 600 + 360 });
    expect(e.summary.work.seconds).toBeNull();
    expect(e.summary.recovery.seconds).toBeNull();
    expect(e.unknown).toEqual([
      { path: [1, 0], reason: "distance-without-pace" },
      { path: [2], reason: "reps-without-rep-time" },
      { path: [2], reason: "set-rest-unset" },
    ]);
    expect(e.steps.find((s) => pathKey(s.path) === "1.0")).toEqual({ path: [1, 0], executions: 6, secondsEach: null });
    const known = explainWorkout(parsed("10m Z1\n6x (400mtr Z5, rest 1m)\n3x8 Pull-up"), { secondsPerKm: 240, secondsPerRep: 3, defaultRestSeconds: 120 });
    expect(known.summary.total.seconds).toBeCloseTo(600 + 6 * (96 + 60) + 3 * (24 + 120), 9);
    expect(known.unknown).toEqual([]);
    expect(known.counts).toEqual({ intervals: 7, sets: 3, rounds: 6 });
  });

  it("turns percentages into concrete targets only from the caller's references", () => {
    const w = parsed("10m 95% pace\n20m 60-80% ftp\n5m 90% hr\n5m Z2");
    expect(explainWorkout(w).steps.every((s) => s.concrete === undefined)).toBe(true);
    const e = explainWorkout(w, { references: { paceSecondsPerKm: 240, ftpWatts: 250 } });
    expect(e.steps.map((s) => s.concrete)).toEqual([{ of: "pace", secondsPerKm: (240 * 100) / 95 }, { of: "ftp", watts: 200, fromWatts: 150 }, undefined, undefined]);
    // 105 % pace is faster than the reference: fewer seconds per km.
    const fast = explainWorkout(parsed("1km 105% pace"), { references: { paceSecondsPerKm: 210 } });
    expect(fast.steps[0]?.concrete).toEqual({ of: "pace", secondsPerKm: 200 });
    expect(explainWorkout(parsed("5m 90% hr"), { references: { hrBpm: 170 } }).steps[0]?.concrete).toEqual({ of: "hr", bpm: 153 });
  });

  it("counts EMOM minutes per step and AMRAP as one block", () => {
    const e = explainWorkout(parsed("emom 10m (1x3 Pull-up, 1x10 Push-up, rest 1m)\namrap 12m (1x5 Dip, 400mtr Z4)"));
    expect(e.steps.slice(0, 3).map((s) => s.executions)).toEqual([4, 3, 3]);
    expect(e.summary.recovery.seconds).toBe(180);
    expect(e.summary.byIntensity).toEqual([
      { intensity: { kind: "emom" }, time: { seconds: 420, knownSeconds: 420 } },
      { intensity: { kind: "rest" }, time: { seconds: 180, knownSeconds: 180 } },
      { intensity: { kind: "amrap" }, time: { seconds: 720, knownSeconds: 720 } },
    ]);
    expect(e.steps.slice(3)).toEqual([
      { path: [1, 0], executions: null, secondsEach: null },
      { path: [1, 1], executions: null, secondsEach: null },
    ]);
    // As many as you can: no unknown is reported for a distance inside an AMRAP, its time is the block's.
    expect(e.unknown).toEqual([]);
    expect(e.counts).toEqual({ intervals: 0, sets: 7, rounds: 0 });
  });

  it("agrees with workoutDuration on long workouts up to rounding (seed -57200954)", () => {
    // Reduced counterexample: 3286 bars near 1.15e8 s in all, with half seconds, add up to ~5e-7 s less than the total.
    const w = parsed(`circuit 5x (
  4x (
    circuit 3x (9x1 a rest 22h30m48s)
    8h34m7s
    3x (5x52748s a rest 9h4m33s, rest 20h29m23s, 10x30 A rest 13h38m43s)
  )
  5x (17h36m30s, circuit 2x (47012mtr, rest 6h5m5s))
  5x (5x (97267mtr), 3x (15h34m39s))
)
1x (emom 1m (circuit 1x (1x1 A)))`);
    const opts = { secondsPerRep: 3, defaultRestSeconds: 60, secondsPerKm: 300 };
    const total = workoutDuration(w, opts).seconds;
    expectClose(explainWorkout(w, opts).summary.total.knownSeconds, total);
    expectClose(previewBars(w, opts).reduce((a, b) => a + b.durationSeconds, 0), total);
  });

  it("agrees with workoutDuration and with the preview bars (two independent paths)", () => {
    fc.assert(
      fc.property(workoutArb, fc.boolean(), (w, withTimes) => {
        const opts = withTimes ? { secondsPerRep: 3, defaultRestSeconds: 60, secondsPerKm: 300 } : {};
        const e = explainWorkout(w, opts);
        const d = workoutDuration(w, opts);
        expectClose(e.summary.total.knownSeconds, d.seconds);
        expect(e.summary.total.seconds === null).toBe(!d.exact);
        expectClose(e.summary.work.knownSeconds + e.summary.recovery.knownSeconds, d.seconds);
        const byIntensity = e.summary.byIntensity.reduce((a, x) => a + x.time.knownSeconds, 0);
        expectClose(byIntensity, d.seconds);
        const phases = e.phases.reduce((a, p) => a + p.summary.total.knownSeconds, 0);
        expectClose(phases, d.seconds);
        const bars = previewBars(w, opts);
        if (bars.length < MAX_PREVIEW_BARS) {
          expectClose(bars.reduce((a, b) => a + b.durationSeconds, 0), d.seconds);
          const restBars = bars.filter((b) => b.role === "rest").reduce((a, b) => a + b.durationSeconds, 0);
          expectClose(restBars, e.summary.recovery.knownSeconds);
        }
      }),
      { numRuns: 300 },
    );
  });
});

// ------------------------------------------------------------------------------------------- intervals.icu

describe("intervals.icu after edits", () => {
  const icuLabel = fc.array(fc.constantFrom("Hard", "Easy", "Float", "Ripresa"), { minLength: 1, maxLength: 2 }).map((w) => w.join(" "));
  const icuInterval: fc.Arbitrary<Step> = fc
    .record({
      label: fc.option(icuLabel, { nil: undefined }),
      duration: fc.oneof(fc.integer({ min: 1, max: 20000 }).map((seconds) => ({ seconds })), fc.integer({ min: 1, max: 99999 }).map((meters) => ({ meters }))),
      zone: fc.option(zoneArb, { nil: undefined }),
    })
    .map((s) => ({ kind: "interval" as const, ...(s.label !== undefined ? { label: s.label } : {}), duration: s.duration, ...(s.zone !== undefined ? { target: { zone: s.zone } } : {}) }));
  const icuStep: fc.Arbitrary<Step> = fc.oneof(
    icuInterval,
    fc.record({ times: fc.integer({ min: 1, max: 30 }), steps: fc.array(icuInterval, { minLength: 1, maxLength: 4 }) }).map((r) => ({ kind: "repeat" as const, ...r })),
  );
  const icuWorkout = fc.array(icuStep, { minLength: 1, maxLength: 6 }).map((steps): Workout => ({ steps }));

  it("translates the edited workout back to itself whenever it is representable", () => {
    let checked = 0;
    fc.assert(
      fc.property(icuWorkout, fc.array(opArb, { minLength: 1, maxLength: 3 }), fc.constantFrom("Run", "Ride"), (w, ops, type) => {
        let current = w;
        for (const op of ops) {
          const r = apply(current, op);
          if (r.ok) current = r.value;
        }
        const description = workoutToIcuDescription(current, type);
        if (!description.ok) return;
        checked++;
        expect(icuDescriptionToWorkout(description.value, type)).toEqual({ ok: true, value: current });
      }),
      { numRuns: 400 },
    );
    expect(checked).toBeGreaterThan(50);
  });

  it("refuses to send an edited workout the user did not queue", () => {
    const original = parsed("10m Z2\n4x (1m Z5, 1m Z1)");
    const edited = value(setIntensity(original, [1, 0], { target: { zone: 4 } }));
    const local = value(
      createPlannedWorkout({ id: "w-1", day: "2026-11-03" as IsoDate, title: "Intervals", sport: "running", script: printScript(original), source: "local", sync: "local-only" }),
    );
    const changed = value(changeWorkout([local], "w-1", { script: value(workoutToScript(edited)) }))[0] as PlannedWorkout;
    expect(changed.sync).toBe("local-only");
    const refused = buildIcuUpdate(changed);
    expect(refused.ok ? "" : refused.error.code).toBe("not-queued");
    const queued = value(queueForSend([changed], "w-1"))[0] as PlannedWorkout;
    const body = value(buildIcuUpdate(queued));
    expect(body.kind).toBe("create");
    expect(body.kind === "create" ? body.body.description : "").toBe(value(workoutToIcuDescription(edited, "Run")));
  });
});
