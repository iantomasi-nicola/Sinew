import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MAX_PREVIEW_BARS,
  parseScript,
  previewBars,
  printScript,
  workoutDuration,
  type ParseIssue,
  type Step,
  type Workout,
  type Zone,
} from "./script";

function parsed(text: string): Workout {
  const r = parseScript(text);
  if (!r.ok) throw new Error(`unexpected issues: ${JSON.stringify(r.error)}`);
  return r.value;
}

function issues(text: string): readonly ParseIssue[] {
  const r = parseScript(text);
  if (r.ok) throw new Error("expected issues");
  return r.error;
}

describe("endurance scripts", () => {
  it("parses the classic repeated-intervals session on one line", () => {
    const w = parsed("10m Z1 / 5x (3m 95% pace, 2m Z1) / 10m Z1");
    expect(w.steps).toEqual([
      { kind: "interval", duration: { seconds: 600 }, target: { zone: 1 } },
      {
        kind: "repeat",
        times: 5,
        steps: [
          { kind: "interval", duration: { seconds: 180 }, target: { percent: 95, of: "pace" } },
          { kind: "interval", duration: { seconds: 120 }, target: { zone: 1 } },
        ],
      },
      { kind: "interval", duration: { seconds: 600 }, target: { zone: 1 } },
    ]);
    expect(workoutDuration(w)).toEqual({ seconds: 600 + 5 * 300 + 600, exact: true });
  });

  it("parses a fartlek with distances, rpe, labels and nested repeats over several lines", () => {
    const w = parsed(`# Fartlek
15m Z2 "easy start"
3x (
  2x (1m rpe 8, 1m Z1)
  rest 2m
  400mtr 105% pace "fast"
)
1.5km Z2
10m 70% hr
`);
    expect(w.title).toBe("Fartlek");
    expect(w.steps).toHaveLength(4);
    expect(w.steps[0]).toEqual({ kind: "interval", label: "easy start", duration: { seconds: 900 }, target: { zone: 2 } });
    expect(w.steps[1]).toEqual({
      kind: "repeat",
      times: 3,
      steps: [
        { kind: "repeat", times: 2, steps: [{ kind: "interval", duration: { seconds: 60 }, target: { rpe: 8 } }, { kind: "interval", duration: { seconds: 60 }, target: { zone: 1 } }] },
        { kind: "rest", seconds: 120 },
        { kind: "interval", label: "fast", duration: { meters: 400 }, target: { percent: 105, of: "pace" } },
      ],
    });
    expect(w.steps[2]).toEqual({ kind: "interval", duration: { meters: 1500 }, target: { zone: 2 } });
    // The distance parts have no time unless a pace is given: the duration says so.
    expect(workoutDuration(w).exact).toBe(false);
    expect(workoutDuration(w, { secondsPerKm: 300 })).toEqual({ seconds: 900 + 3 * (2 * 120 + 120 + 120) + 450 + 600, exact: true });
  });

  it("parses ramps, compound durations and uppercase", () => {
    const w = parsed("1H30M Z2\n10m 60-80% FTP\n1m30s Z7");
    expect(w.steps).toEqual([
      { kind: "interval", duration: { seconds: 5400 }, target: { zone: 2 } },
      { kind: "interval", duration: { seconds: 600 }, target: { percent: 80, of: "ftp" }, ramp: { from: 60, to: 80 } },
      { kind: "interval", duration: { seconds: 90 }, target: { zone: 7 } },
    ]);
  });

  it("accepts 'N rest' as well as 'rest N'", () => {
    expect(parsed("90s rest").steps).toEqual([{ kind: "rest", seconds: 90 }]);
  });
});

describe("strength and calisthenics scripts", () => {
  it("parses a calisthenics session with pull-ups, dips, holds and rings", () => {
    const w = parsed(`# Pull and push
5x5 Pull-up +10kg rir 2 rest 2m "strict, chin over bar"
4x8 Dip bw rir 1 rest 90s
3x30s L-sit rest 1m
3x10 Ring row rest 60s
`);
    expect(w.steps).toEqual([
      { kind: "strength", exercise: "Pull-up", sets: 5, reps: 5, load: { kg: 10 }, rir: 2, restSeconds: 120, notes: "strict, chin over bar" },
      { kind: "strength", exercise: "Dip", sets: 4, reps: 8, load: { bodyweight: true }, rir: 1, restSeconds: 90 },
      { kind: "strength", exercise: "L-sit", sets: 3, reps: { seconds: 30 }, restSeconds: 60 },
      { kind: "strength", exercise: "Ring row", sets: 3, reps: 10, restSeconds: 60 },
    ]);
    // 5 sets of 5 + 4 sets of 8 + 3x30s + 3x10: reps need a pace per rep, so without it the total is a lower bound.
    expect(workoutDuration(w).exact).toBe(false);
    const d = workoutDuration(w, { secondsPerRep: 3 });
    expect(d).toEqual({ seconds: 5 * (15 + 120) + 4 * (24 + 90) + 3 * (30 + 60) + 3 * (30 + 60), exact: true });
  });

  it("parses a strength session with percentages of 1RM and assisted load", () => {
    const w = parsed(`5x3 Back squat 85%1RM rir 1 rest 3m
3x8 Romanian deadlift 60kg rest 2m
3x6 Assisted pull-up -20kg`);
    expect(w.steps[0]).toEqual({ kind: "strength", exercise: "Back squat", sets: 5, reps: 3, load: { percentOf1RM: 85 }, rir: 1, restSeconds: 180 });
    expect(w.steps[1]).toMatchObject({ load: { kg: 60 } });
    expect(w.steps[2]).toMatchObject({ load: { kg: -20 } });
    // The last exercise has no rest: unknown unless the caller supplies a default, never an invisible one.
    expect(workoutDuration(w, { secondsPerRep: 3 }).exact).toBe(false);
    expect(workoutDuration(w, { secondsPerRep: 3, defaultRestSeconds: 90 }).exact).toBe(true);
  });

  it("parses an EMOM of 12 minutes", () => {
    const w = parsed(`emom 12m (
  1x3 Muscle-up
  1x12 Push-up
)`);
    expect(w.steps).toEqual([
      { kind: "emom", minutes: 12, steps: [{ kind: "strength", exercise: "Muscle-up", sets: 1, reps: 3 }, { kind: "strength", exercise: "Push-up", sets: 1, reps: 12 }] },
    ]);
    expect(workoutDuration(w)).toEqual({ seconds: 720, exact: true });
    const bars = previewBars(w);
    expect(bars).toHaveLength(12);
    expect(bars[0]).toMatchObject({ startSeconds: 0, durationSeconds: 60, label: "Muscle-up" });
    expect(bars[1]).toMatchObject({ startSeconds: 60, label: "Push-up" });
    expect(bars[11]).toMatchObject({ startSeconds: 660, label: "Push-up", path: [0, 1], role: "work" });
  });

  it("parses an AMRAP of 15 minutes", () => {
    const w = parsed("amrap 15m (1x4 Pull-up, 1x5 Dip, 1x7 Push-up)");
    expect(w.steps).toHaveLength(1);
    expect(w.steps[0]).toMatchObject({ kind: "amrap", minutes: 15 });
    expect(workoutDuration(w)).toEqual({ seconds: 900, exact: true });
    expect(previewBars(w)).toEqual([{ startSeconds: 0, durationSeconds: 900, height: 0.7, label: "AMRAP", path: [0], role: "work" }]);
  });

  it("parses a six-station circuit and a superset as repeats of single sets", () => {
    const w = parsed(`circuit 3x (
  1x10 Goblet squat 16kg
  1x10 Push-up
  1x10 Ring row
  1x20s Plank
  1x12 Kettlebell swing 16kg
  1x10 Sit-up
  rest 90s
)
3x (1x8 Pull-up; 1x10 Dip; rest 1m30s)`);
    const circuit = w.steps[0];
    expect(circuit).toMatchObject({ kind: "circuit", rounds: 3 });
    expect(circuit?.kind === "circuit" ? circuit.steps : []).toHaveLength(7);
    expect(w.steps[1]).toMatchObject({ kind: "repeat", times: 3 });
    const bars = previewBars(w, { secondsPerRep: 3, defaultRestSeconds: 30 });
    // Circuit: 3 rounds x (6 stations x (work + rest) + 90 s rest bar); the superset follows.
    expect(bars.filter((b) => b.label === "Goblet squat")).toHaveLength(3);
    expect(bars[0]).toMatchObject({ startSeconds: 0, durationSeconds: 30, label: "Goblet squat" });
    expect(bars[1]).toMatchObject({ startSeconds: 30, durationSeconds: 30 });
  });
});

describe("preview bars", () => {
  it("lays the endurance bars end to end with normalized heights", () => {
    const bars = previewBars(parsed("10m Z1\n2x (3m 95% pace, 2m Z1)\n5m 140% ftp"));
    expect(bars.map((b) => [b.startSeconds, b.durationSeconds])).toEqual([[0, 600], [600, 180], [780, 120], [900, 180], [1080, 120], [1200, 300]]);
    for (const b of bars) {
      expect(b.height).toBeGreaterThanOrEqual(0);
      expect(b.height).toBeLessThanOrEqual(1);
    }
    expect(bars[0]).toMatchObject({ zone: 1 });
    expect(bars[1]?.zone).toBeUndefined();
    expect(bars[5]?.height).toBe(1);
    expect(bars.map((b) => b.path)).toEqual([[0], [1, 0], [1, 1], [1, 0], [1, 1], [2]]);
  });

  it("draws one bar per set with the rest after it", () => {
    const bars = previewBars(parsed("2x30s Plank rest 45s"));
    expect(bars).toEqual([
      { startSeconds: 0, durationSeconds: 30, height: 0.7, label: "Plank", path: [0], role: "work" },
      { startSeconds: 30, durationSeconds: 45, height: 0.1, path: [0], role: "rest" },
      { startSeconds: 75, durationSeconds: 30, height: 0.7, label: "Plank", path: [0], role: "work" },
      { startSeconds: 105, durationSeconds: 45, height: 0.1, path: [0], role: "rest" },
    ]);
  });

  it("does not draw pieces of unknown duration", () => {
    expect(previewBars(parsed("3x8 Pull-up rest 1m\n400mtr Z4"))).toEqual([
      { startSeconds: 0, durationSeconds: 60, height: 0.1, path: [0], role: "rest" },
      { startSeconds: 60, durationSeconds: 60, height: 0.1, path: [0], role: "rest" },
      { startSeconds: 120, durationSeconds: 60, height: 0.1, path: [0], role: "rest" },
    ]);
  });

  it("caps the number of bars for huge expansions", () => {
    const bars = previewBars(parsed("100x (100x (1m Z1))"));
    expect(bars).toHaveLength(MAX_PREVIEW_BARS);
  });
});

describe("error reporting", () => {
  it("points at the exact line and column and reports every problem", () => {
    const found = issues(`10m Z1
5m Z9
3x8
rest abc
4q Z2
10m 95% banana`);
    expect(found.map((i) => [i.line, i.column])).toEqual([
      [2, 4],
      [3, 1],
      [4, 6],
      [5, 1],
      [6, 9],
    ]);
    expect(found[0]?.message).toContain("Z1 to Z7");
    expect(found[3]?.message).toContain("Unknown step");
  });

  it("reports an unterminated quote, bad escapes and a missing bracket", () => {
    expect(issues('10m Z1 "easy')).toEqual([{ line: 1, column: 8, message: expect.stringContaining("Unterminated") as string }]);
    expect(issues('10m Z1 "a\\nb"')[0]).toMatchObject({ line: 1, column: 10 });
    const open = issues("2x (\n3m Z4\n");
    expect(open).toEqual([{ line: 1, column: 4, message: expect.stringContaining("Missing ')'") as string }]);
    expect(issues("3m Z4\n)")[0]).toMatchObject({ line: 2, column: 1 });
  });

  it("explains missing or wrong parts of a strength line", () => {
    expect(issues("3x8")[0]).toMatchObject({ line: 1, column: 1, message: expect.stringContaining("exercise name") as string });
    expect(issues("3x8 Dip +5kg +10kg")[0]).toMatchObject({ line: 1, column: 14 });
    expect(issues("3x8 Dip rir")[0]).toMatchObject({ line: 1, column: 9 });
    expect(issues("0x8 Dip")[0]).toMatchObject({ line: 1, column: 1 });
  });

  it("rejects an empty script, empty blocks and a missing bracket after a repeat", () => {
    expect(issues("   \n\n")).toEqual([{ line: 1, column: 1, message: "The script has no steps." }]);
    expect(issues("3x ()")[0]).toMatchObject({ line: 1, column: 4 });
    expect(issues("3x 10m Z1")[0]).toMatchObject({ line: 1, column: 1 });
    expect(issues("emom (3x8 Dip)")[0]).toMatchObject({ line: 1, column: 1 });
  });

  it("keeps going after a broken block and still reports later lines", () => {
    const found = issues("0x (10m Z1)\n5m Z9");
    expect(found.map((i) => i.line)).toEqual([1, 2]);
  });
});

describe("hostile input", () => {
  it("rejects nesting deeper than 8 levels without crashing", () => {
    const ok8 = `${"2x (".repeat(8)}1m Z1${")".repeat(8)}`;
    expect(parseScript(ok8).ok).toBe(true);
    const deep = `${"2x (".repeat(9)}1m Z1${")".repeat(9)}`;
    const found = issues(deep);
    expect(found).toHaveLength(1);
    expect(found[0]?.message).toContain("nested too deeply");
    const huge = `${"1x (".repeat(50000)}`;
    expect(parseScript(huge).ok).toBe(false);
  });

  it("rejects more than 1000 repetitions, and absurd products of nested repeats", () => {
    expect(issues("1001x (1m Z1)")[0]).toMatchObject({ line: 1, column: 1 });
    expect(parseScript("1000x (1m Z1)").ok).toBe(true);
    expect(issues("1000x (1000x (1m Z1))")[0]?.message).toContain("Too many repetitions");
    expect(issues("1001x8 Dip")[0]?.message).toContain("Sets");
    expect(issues("3x1001 Dip")[0]?.message).toContain("Reps");
  });

  it("rejects very long lines, long inputs and control characters", () => {
    expect(issues(`10m Z1 "${"a".repeat(3000)}"`)[0]).toMatchObject({ line: 1, column: 2001 });
    expect(issues("x".repeat(100001))[0]).toMatchObject({ line: 1, column: 1 });
    expect(issues("10m Z1\n5m\u0000 Z2")[0]).toMatchObject({ line: 2, column: 3 });
    expect(issues("10m Z1\u001b")[0]).toMatchObject({ line: 1, column: 7 });
  });

  it("limits the number of issues and survives random garbage", () => {
    expect(issues("?\n".repeat(5000)).length).toBeLessThanOrEqual(100);
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (s) => {
        const r = parseScript(s);
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 500 },
    );
    fc.assert(
      fc.property(fc.array(fc.constantFrom("(", ")", "3x", "emom", "10m", "Z4", '"', "rest", " ", "\n", ",", "rir", "2", "3x8", "Dip", "kg", "%", "#"), { maxLength: 80 }), (parts) => {
        const r = parseScript(parts.join(" "));
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 1000 },
    );
  });
});

// ------------------------------------------------------------------------------------ round-trip property

const secondsArb = fc.integer({ min: 1, max: 86400 });
const zoneArb = fc.integer({ min: 1, max: 7 }).map((z) => z as Zone);
const decimalArb = (max: number): fc.Arbitrary<number> => fc.integer({ min: 1, max: max * 4 }).map((n) => n / 4);
const textArb = fc.string({ unit: "grapheme-ascii", maxLength: 30 });
const reserved = new Set(["bw", "rir", "rest", "emom", "amrap", "circuit"]);
const wordArb = fc.stringMatching(/^[A-Za-z][A-Za-z-]{0,9}$/).filter((w) => !reserved.has(w.toLowerCase()));
const nameArb = fc.array(wordArb, { minLength: 1, maxLength: 3 }).map((ws) => ws.join(" "));

const intervalArb: fc.Arbitrary<Step> = fc
  .tuple(
    fc.oneof(secondsArb.map((seconds) => ({ seconds })), fc.integer({ min: 1, max: 100000 }).map((meters) => ({ meters }))),
    fc.oneof(
      fc.constant(undefined),
      zoneArb.map((zone) => ({ zone })),
      fc.tuple(decimalArb(500), fc.constantFrom("ftp", "pace", "hr" as const)).map(([percent, of]) => ({ percent, of })),
      fc.integer({ min: 1, max: 10 }).map((rpe) => ({ rpe })),
    ),
    fc.option(decimalArb(500), { nil: undefined }),
    fc.option(textArb, { nil: undefined }),
  )
  .map(([duration, target, rampFrom, label]): Step => {
    const ramp = target !== undefined && "percent" in target && rampFrom !== undefined ? { from: rampFrom, to: target.percent } : undefined;
    return {
      kind: "interval",
      duration,
      ...(target !== undefined ? { target } : {}),
      ...(ramp !== undefined ? { ramp } : {}),
      ...(label !== undefined ? { label } : {}),
    };
  });

const restArb: fc.Arbitrary<Step> = secondsArb.map((seconds) => ({ kind: "rest", seconds }));

const strengthArb: fc.Arbitrary<Step> = fc
  .tuple(
    nameArb,
    fc.integer({ min: 1, max: 1000 }),
    fc.oneof(fc.integer({ min: 1, max: 1000 }), secondsArb.map((seconds) => ({ seconds }))),
    fc.oneof(
      fc.constant(undefined),
      fc.integer({ min: -4000, max: 4000 }).map((n) => ({ kg: n / 4 })),
      decimalArb(500).map((percentOf1RM) => ({ percentOf1RM })),
      fc.constant({ bodyweight: true as const }),
    ),
    fc.option(secondsArb, { nil: undefined }),
    fc.option(fc.integer({ min: 0, max: 20 }).map((n) => n / 2), { nil: undefined }),
    fc.option(textArb, { nil: undefined }),
  )
  .map(([exercise, sets, reps, load, restSeconds, rir, notes]): Step => ({
    kind: "strength",
    exercise,
    sets,
    reps,
    ...(load !== undefined ? { load } : {}),
    ...(restSeconds !== undefined ? { restSeconds } : {}),
    ...(rir !== undefined ? { rir } : {}),
    ...(notes !== undefined ? { notes } : {}),
  }));

const leafArb = fc.oneof(intervalArb, restArb, strengthArb);

function stepArb(depth: number): fc.Arbitrary<Step> {
  if (depth <= 0) return leafArb;
  const inner = fc.array(stepArb(depth - 1), { minLength: 1, maxLength: 3 });
  return fc.oneof(
    leafArb,
    fc.tuple(fc.integer({ min: 1, max: 5 }), inner).map(([times, steps]): Step => ({ kind: "repeat", times, steps })),
    fc.tuple(fc.integer({ min: 1, max: 5 }), inner).map(([rounds, steps]): Step => ({ kind: "circuit", rounds, steps })),
    fc.tuple(fc.constantFrom("emom", "amrap" as const), fc.integer({ min: 1, max: 600 }), inner).map(([kind, minutes, steps]): Step => ({ kind, minutes, steps })),
  );
}

const workoutArb: fc.Arbitrary<Workout> = fc
  .tuple(
    fc.option(fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 #"\\(),/;-]{0,30}[A-Za-z0-9]$/), { nil: undefined }),
    fc.array(stepArb(3), { minLength: 1, maxLength: 4 }),
  )
  .map(([title, steps]): Workout => (title === undefined ? { steps } : { title, steps }));

describe("print and parse", () => {
  it("round-trips every generated workout", () => {
    fc.assert(
      fc.property(workoutArb, (w) => {
        const text = printScript(w);
        const back = parseScript(text);
        expect(back).toEqual({ ok: true, value: w });
        expect(printScript((back as { value: Workout }).value)).toBe(text);
      }),
      { numRuns: 1000 },
    );
  });

  it("prints a canonical form", () => {
    const w = parsed("10m Z1 / 5x (3m 95% pace, 2m Z1) / 1h30m Z2 \"long\" / 3x8 pull-up +10kg rir 2 rest 90s");
    expect(printScript(w)).toBe(`10m Z1
5x (
  3m 95% pace
  2m Z1
)
1h30m Z2 "long"
3x8 pull-up +10kg rir 2 rest 1m30s
`);
  });

  it("reads back the printed form of every real example", () => {
    for (const text of ["10m Z1 / 5x (3m 95% pace, 2m Z1) / 10m Z1", "emom 12m (1x3 Muscle-up, 1x12 Push-up)", "amrap 15m (1x4 Pull-up, 1x5 Dip)", "5x3 Back squat 85%1RM rir 1 rest 3m"]) {
      const w = parsed(text);
      expect(parsed(printScript(w))).toEqual(w);
    }
  });
});
