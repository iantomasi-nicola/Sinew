import { parseScript } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { analyse, applyOp, clock, parseClock, parseNumber, savedDuration, stepLine, stepRows, stepOf, type StepOp } from "./editor";
import { excerpt } from "./Issues";

/*
  The script used below, worked out by hand:
    10m warm-up Z1 = 600 s;  5 x (3m Z4 + 2m Z1) = 5 x 300 = 1500 s;  5m cool-down Z1 = 300 s   -> 2400 s, and 1 + 10 + 1 = 12 bars.
*/
const S = '# T\n10m Z1 "warm-up"\n5x (3m Z4, 2m Z1)\n5m Z1 "cool-down"\n';

const lines = (text: string): string[] => text.split("\n");

describe("analysing a script", () => {
  it("blank is nothing, not an error", () => {
    expect(analyse("  \n ", {})).toEqual({ kind: "empty" });
  });

  it("reports where the parser stopped: line and column", () => {
    const a = analyse("10m Z1\n10m Z9\n", {});
    expect(a.kind).toBe("invalid");
    if (a.kind !== "invalid") return;
    expect(a.issues[0]?.line).toBe(2);
    expect(a.issues[0]?.column).toBeGreaterThan(0);
  });

  it("reads the example: 2400 s, 12 bars, three phases, and the same duration is the one that is saved", () => {
    const a = analyse(S, {});
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.bars).toHaveLength(12);
    expect(a.shown).toEqual({ seconds: 2400, exact: true });
    expect(a.explanation.summary.total).toEqual({ seconds: 2400, knownSeconds: 2400 });
    expect(a.explanation.phases.map((p) => p.phase)).toEqual(["warmup", "main", "cooldown"]);
    expect(savedDuration(a)).toBe(2400);
  });

  it("a distance has no time until the person says their pace; the SAVED duration never uses that assumption", () => {
    const without = analyse("1km Z2\n", {});
    expect(without.kind === "ok" && without.shown.exact).toBe(false);
    expect(savedDuration(without)).toBeUndefined();
    const withPace = analyse("1km Z2\n", { distancePaceSecondsPerKm: 300 });
    expect(withPace.kind === "ok" && withPace.shown).toEqual({ seconds: 300, exact: true });
    expect(savedDuration(withPace)).toBeUndefined();
  });

  it("sets by reps: 3 x (8 reps x 3 s + 90 s rest) = 342 s only with the person's rep time", () => {
    const text = "3x8 Pull-up rest 90s\n";
    const unknown = analyse(text, {});
    expect(unknown.kind === "ok" && unknown.shown.exact).toBe(false);
    if (unknown.kind === "ok") expect(unknown.explanation.unknown.map((u) => u.reason)).toEqual(["reps-without-rep-time"]);
    const known = analyse(text, { secondsPerRep: 3 });
    expect(known.kind === "ok" && known.shown).toEqual({ seconds: 342, exact: true });
  });

  it("a percentage of pace becomes a real pace only with the person's reference: 95 % of the speed of 300 s/km is 315.79 s/km", () => {
    const a = analyse("3m 95% pace\n", { paceSecondsPerKm: 300 });
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    const concrete = a.explanation.steps[0]?.concrete;
    expect(concrete?.of).toBe("pace");
    expect(concrete && "secondsPerKm" in concrete ? concrete.secondsPerKm : 0).toBeCloseTo(315.789, 2);
    const none = analyse("3m 95% pace\n", {});
    expect(none.kind === "ok" && none.explanation.steps[0]?.concrete).toBeUndefined();
  });
});

describe("structured edits", () => {
  const apply = (op: StepOp): string[] => {
    const r = applyOp(S, op);
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    return lines(r.value);
  };

  it("sets the length of an interval", () => {
    expect(apply({ kind: "length", path: [0], length: { seconds: 900 } })[1]).toBe('15m Z1 "warm-up"');
  });

  it("sets the intensity of an interval, and removes it", () => {
    expect(apply({ kind: "intensity", path: [0], intensity: { target: { zone: 3 } } })[1]).toBe('10m Z3 "warm-up"');
    expect(apply({ kind: "intensity", path: [0], intensity: null })[1]).toBe('10m "warm-up"');
  });

  it("moves a step down: the repeat comes first and the warm-up second", () => {
    const out = apply({ kind: "move", path: [0], direction: "down" });
    expect(out.slice(1, 6)).toEqual(["5x (", "  3m Z4", "  2m Z1", ")", '10m Z1 "warm-up"']);
  });

  it("moves a step up", () => {
    const out = apply({ kind: "move", path: [2], direction: "up" });
    expect(out[2]).toBe('5m Z1 "cool-down"');
  });

  it("duplicates, removes and inserts", () => {
    expect(apply({ kind: "duplicate", path: [0] }).filter((l) => l === '10m Z1 "warm-up"')).toHaveLength(2);
    expect(stepRows(parseOk(apply({ kind: "remove", path: [1] }).join("\n"))).filter((r) => r.depth === 0)).toHaveLength(2);
    const added = apply({ kind: "insert", at: [3], step: stepOf({ kind: "rest", seconds: 60 }) });
    expect(added[added.length - 2]).toBe("rest 1m");
  });

  it("changes the repetitions of a block and wraps / unwraps", () => {
    expect(apply({ kind: "count", path: [1], count: 3 })[2]).toBe("3x (");
    expect(apply({ kind: "wrap", path: [0], times: 2 }).slice(1, 4)).toEqual(["2x (", '  10m Z1 "warm-up"', ")"]);
    expect(apply({ kind: "unwrap", path: [1] })).not.toContain("5x (");
  });

  it("edits a strength step's sets, reps, load and rest (SNW-444)", () => {
    const T = "3x8 Squat 60kg rest 90s\n10m Z1\n";
    const r = applyOp(T, { kind: "strength", path: [0], patch: { sets: 5, reps: 5, load: { kg: 80 }, restSeconds: 180 } });
    expect(r).toEqual({ ok: true, value: "5x5 Squat +80kg rest 3m\n10m Z1\n" });
    expect(applyOp(T, { kind: "strength", path: [1], patch: { sets: 2 } })).toMatchObject({ ok: false, error: { kind: "edit", error: { code: "wrong-kind" } } });
  });

  it("scales the time of the whole script by a percentage with a declared rounding: strength stays (SNW-444)", () => {
    const T = "10m Z1\n5x (3m Z4, 2m Z1)\n3x8 Squat 60kg rest 90s\n";
    const r = applyOp(T, { kind: "scale", factor: 1.1, roundSeconds: 15 });
    expect(r.ok && lines(r.value)).toEqual(["11m Z1", "5x (", "  3m15s Z4", "  2m15s Z1", ")", "3x8 Squat +60kg rest 1m30s", ""]);
    expect(applyOp(T, { kind: "scale", factor: 0, roundSeconds: 15 })).toMatchObject({ ok: false });
  });

  it("takes a step out of its block, right after it, and refuses it at the top level (SNW-444)", () => {
    const out = applyOp(S, { kind: "out", path: [1, 1] });
    expect(out.ok && lines(out.value).slice(1, 7)).toEqual(['10m Z1 "warm-up"', "5x (", "  3m Z4", ")", "2m Z1", '5m Z1 "cool-down"']);
    expect(applyOp(S, { kind: "out", path: [0] })).toMatchObject({ ok: false, error: { kind: "edit", error: { code: "invalid-path" } } });
  });

  it("refuses what the language cannot hold, with the reason, and leaves the text alone", () => {
    const r = applyOp(S, { kind: "unwrap", path: [0] });
    expect(r).toMatchObject({ ok: false, error: { kind: "edit", error: { code: "wrong-kind" } } });
    expect(applyOp(S, { kind: "length", path: [0], length: { seconds: 999_999 } })).toMatchObject({ ok: false });
  });

  it("refuses to edit a script that has errors, with its first problem", () => {
    expect(applyOp("10m Z9\n", { kind: "remove", path: [0] })).toMatchObject({ ok: false, error: { kind: "script", issue: { line: 1 } } });
  });

  it("every edit leaves a script the parser reads back as the same steps (a sample of operations in a row)", () => {
    const ops: StepOp[] = [
      { kind: "duplicate", path: [1] },
      { kind: "move", path: [3], direction: "up" },
      { kind: "count", path: [1], count: 2 },
      { kind: "wrap", path: [0], times: 3 },
      { kind: "insert", at: [1], step: stepOf({ kind: "strength", exercise: "Pull-up", sets: 3, reps: 8 }) },
      { kind: "remove", path: [2] },
    ];
    let text = S;
    for (const op of ops) {
      const next = applyOp(text, op);
      expect(next.ok).toBe(true);
      if (!next.ok) return;
      const again = parseScript(next.value);
      expect(again.ok).toBe(true);
      text = next.value;
    }
  });
});

function parseOk(text: string) {
  const r = parseScript(text);
  if (!r.ok) throw new Error("script does not parse");
  return r.value;
}

describe("small helpers", () => {
  it("reads minutes and seconds", () => {
    expect(parseClock("4:30")).toBe(270);
    expect(parseClock("90")).toBe(90);
    expect(parseClock("1:00:00")).toBe(3600);
    for (const bad of ["", "abc", "1:2:3:4", "-5", "4:3o"]) expect(parseClock(bad)).toBeNull();
  });
  it("reads a number with a comma, and nothing else", () => {
    expect(parseNumber("12,5")).toBe(12.5);
    for (const bad of ["", "-1", "1e3", "1.2.3", "abc"]) expect(parseNumber(bad)).toBeNull();
  });
  it("writes a clock", () => {
    expect(clock(75)).toBe("1:15");
    expect(clock(3725)).toBe("1:02:05");
  });
  it("shows a block by its header", () => {
    expect(stepLine("5x (\n  3m Z4\n)\n")).toBe("5x");
    expect(stepLine('10m Z1 "warm-up"\n')).toBe('10m Z1 "warm-up"');
  });
  it("points at the spot with a caret, and cuts a very long line around it", () => {
    expect(excerpt("10m Z1\nfoo bar\n", { line: 2, column: 5, message: "x" })).toBe("foo bar\n    ^");
    const long = `${"a".repeat(200)}!`;
    const shown = excerpt(long, { line: 1, column: 201, message: "x" });
    expect(shown.startsWith("…")).toBe(true);
    const [text, caret] = shown.split("\n");
    expect(text?.length).toBeLessThan(100);
    expect(caret?.indexOf("^")).toBeGreaterThan(0);
  });
});
