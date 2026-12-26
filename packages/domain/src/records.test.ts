import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import {
  RECORD_KINDS,
  acceptSuggestion,
  bestBySubject,
  createPersonalRecord,
  createRecordDismissal,
  dismissalOf,
  dismissedKeys,
  dismissSuggestion,
  goalMeasure,
  goalValuesFromRecords,
  suggestRecords,
  type PersonalRecord,
  type RecordKind,
  type RecordSuggestion,
  type RecordUnit,
  type SessionResult,
} from "./records";
import { createGoal, type Goal } from "./checkin";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}

const day = (s: string): IsoDate => {
  if (!isIsoDate(s)) throw new Error(`not a date: ${s}`);
  return s;
};

const UNITS: Readonly<Record<RecordKind, RecordUnit>> = {
  "max-reps": "reps",
  "max-load": "kg",
  "best-time": "s",
  "longest-hold": "s",
  "max-distance": "m",
};

function rec(id: string, kind: RecordKind, subject: string, v: number, d = "2026-09-01"): PersonalRecord {
  return value(createPersonalRecord({ id, kind, subject, value: v, unit: UNITS[kind], day: day(d) }));
}

function res(kind: RecordKind, subject: string, v: number, d = "2026-10-27"): SessionResult {
  return { kind, subject, value: v, unit: UNITS[kind], day: day(d) };
}

describe("createPersonalRecord", () => {
  it("creates a frozen record and trims the subject", () => {
    const r = rec("r1", "max-reps", "  Pull-up ", 12);
    expect(r.subject).toBe("Pull-up");
    expect(Object.isFrozen(r)).toBe(true);
  });
  it("keeps optional context and activity link", () => {
    const r = value(createPersonalRecord({ id: "r", kind: "max-load", subject: "Squat", value: 100, unit: "kg", day: day("2026-10-01"), context: "belt", activityId: "a1" }));
    expect(r).toMatchObject({ context: "belt", activityId: "a1" });
  });
  const base = { id: "r", kind: "max-reps", subject: "Pull-up", value: 5, unit: "reps", day: day("2026-10-01") } as const;
  it.each([
    ["invalid-id", { id: "" }],
    ["invalid-kind", { kind: "fastest" as RecordKind }],
    ["invalid-subject", { subject: "  " }],
    ["invalid-value", { value: 0 }],
    ["invalid-value", { value: -3 }],
    ["invalid-value", { value: Number.NaN }],
    ["invalid-unit", { unit: "kg" as RecordUnit }],
    ["invalid-day", { day: "2026-13-01" as IsoDate }],
    ["invalid-activity-id", { activityId: " " }],
  ] as const)("rejects with %s", (code, patch) => {
    expect(createPersonalRecord({ ...base, ...patch })).toEqual({ ok: false, error: code });
  });
});

describe("suggestRecords", () => {
  it("the first pull-up result is a reference, not a record to announce", () => {
    const s = value(suggestRecords([], [res("max-reps", "Pull-up", 10)]));
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ firstResult: true, previousBest: null, improvement: null });
    expect(s[0]?.record.value).toBe(10);
  });
  it("13 reps against a best of 12 is a suggestion of +1", () => {
    const s = value(suggestRecords([rec("r", "max-reps", "Pull-up", 12)], [res("max-reps", "Pull-up", 13)]));
    expect(s[0]).toMatchObject({ firstResult: false, previousBest: 12, improvement: 1 });
  });
  it("12 against 12, and 11 against 12, give nothing", () => {
    const existing = [rec("r", "max-reps", "Pull-up", 12)];
    expect(value(suggestRecords(existing, [res("max-reps", "Pull-up", 12)]))).toEqual([]);
    expect(value(suggestRecords(existing, [res("max-reps", "Pull-up", 11)]))).toEqual([]);
  });
  it("5 km in 21:40 against 22:05 is a suggestion: lower is better, 25 s faster", () => {
    const existing = [rec("r", "best-time", "5 km", 1325)];
    const s = value(suggestRecords(existing, [res("best-time", "5 km", 1300)]));
    expect(s[0]).toMatchObject({ previousBest: 1325, improvement: 25, firstResult: false });
    expect(value(suggestRecords(existing, [res("best-time", "5 km", 1340)]))).toEqual([]);
    expect(value(suggestRecords(existing, [res("best-time", "5 km", 1325)]))).toEqual([]);
  });
  it("compares against the best ever, not the latest", () => {
    const existing = [rec("a", "max-load", "Squat", 120, "2026-01-01"), rec("b", "max-load", "Squat", 100, "2026-06-01")];
    expect(value(suggestRecords(existing, [res("max-load", "Squat", 110)]))).toEqual([]);
    expect(value(suggestRecords(existing, [res("max-load", "Squat", 125)]))[0]?.previousBest).toBe(120);
  });
  it("the same subject with another kind is separate", () => {
    const existing = [rec("r", "max-reps", "Plank", 5)];
    const s = value(suggestRecords(existing, [res("longest-hold", "Plank", 60)]));
    expect(s[0]?.firstResult).toBe(true);
  });
  it("subject matching ignores case and spaces", () => {
    const s = value(suggestRecords([rec("r", "max-reps", "Pull-up", 12)], [res("max-reps", " pull-up ", 12)]));
    expect(s).toEqual([]);
  });
  it("within one session only the best result per subject is proposed", () => {
    const s = value(suggestRecords([rec("r", "max-reps", "Dip", 10)], [res("max-reps", "Dip", 11), res("max-reps", "Dip", 13), res("max-reps", "Dip", 12)]));
    expect(s).toHaveLength(1);
    expect(s[0]?.record.value).toBe(13);
  });
  it("never adds to the existing list", () => {
    const existing = Object.freeze([rec("r", "max-reps", "Pull-up", 12)]);
    const before = JSON.stringify(existing);
    const s = value(suggestRecords(existing, [res("max-reps", "Pull-up", 20), res("max-reps", "Dip", 5)]));
    expect(s).toHaveLength(2);
    expect(JSON.stringify(existing)).toBe(before);
    expect(existing).toHaveLength(1);
  });
  it("rejects hostile results and a unit clash with the existing record", () => {
    expect(suggestRecords([], [{ ...res("max-reps", "Pull-up", 5), value: 0 }])).toEqual({ ok: false, error: "invalid-value" });
    expect(suggestRecords([], [{ ...res("max-reps", "Pull-up", 5), unit: "kg" }])).toEqual({ ok: false, error: "invalid-unit" });
    const clash: PersonalRecord = { ...rec("r", "max-reps", "Pull-up", 5), unit: "kg" };
    expect(suggestRecords([clash], [res("max-reps", "Pull-up", 9)])).toEqual({ ok: false, error: "unit-mismatch" });
  });

  const arbKind = fc.constantFrom<RecordKind>(...RECORD_KINDS);
  const arbValue = fc.integer({ min: 1, max: 5000 });
  it("property: a result equal to or worse than the best never yields a suggestion", () => {
    fc.assert(
      fc.property(arbKind, fc.array(arbValue, { minLength: 1, maxLength: 6 }), fc.nat(1000), (kind, values, slack) => {
        const existing = values.map((v, i) => rec(`r${i}`, kind, "Thing", v));
        const sorted = [...values].sort((a, b) => a - b);
        const best = (kind === "best-time" ? sorted[0] : sorted[sorted.length - 1]) as number;
        const lowered = best - slack;
        const worse = kind === "best-time" ? best + slack : lowered < 1 ? 1 : lowered;
        expect(value(suggestRecords(existing, [res(kind, "Thing", worse)]))).toEqual([]);
      }),
    );
  });
  it("property: a better result always yields exactly one positive improvement", () => {
    fc.assert(
      fc.property(arbKind, arbValue, fc.integer({ min: 1, max: 1000 }), (kind, v, gain) => {
        const better = kind === "best-time" ? v - gain : v + gain;
        fc.pre(better > 0);
        const s = value(suggestRecords([rec("r", kind, "Thing", v)], [res(kind, "Thing", better)]));
        expect(s).toHaveLength(1);
        expect(s[0]?.improvement).toBe(gain);
      }),
    );
  });
  it("property: it never changes the list it is given", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(arbKind, arbValue), { maxLength: 6 }), fc.array(fc.tuple(arbKind, arbValue), { maxLength: 6 }), (a, b) => {
        const existing = a.map(([k, v], i) => rec(`r${i}`, k, "S", v));
        const snapshot = JSON.stringify(existing);
        value(suggestRecords(existing, b.map(([k, v]) => res(k, "S", v))));
        expect(JSON.stringify(existing)).toBe(snapshot);
      }),
    );
  });
});

describe("acceptSuggestion and dismissSuggestion", () => {
  const existing = [rec("r1", "max-reps", "Pull-up", 12)];
  const suggestion = (): RecordSuggestion => {
    const s = value(suggestRecords(existing, [res("max-reps", "Pull-up", 13)]))[0];
    if (s === undefined) throw new Error("no suggestion");
    return s;
  };
  it("adding is explicit and returns a new list, the old one is untouched", () => {
    const next = value(acceptSuggestion(existing, suggestion(), "r2"));
    expect(next.map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(next[1]).toMatchObject({ value: 13, subject: "Pull-up" });
    expect(existing).toHaveLength(1);
  });
  it("after accepting, the same result is no longer a suggestion", () => {
    const next = value(acceptSuggestion(existing, suggestion(), "r2"));
    expect(value(suggestRecords(next, [res("max-reps", "Pull-up", 13)]))).toEqual([]);
  });
  it("rejects a blank or duplicate id", () => {
    expect(acceptSuggestion(existing, suggestion(), " ")).toEqual({ ok: false, error: "invalid-id" });
    expect(acceptSuggestion(existing, suggestion(), "r1")).toEqual({ ok: false, error: "duplicate-id" });
  });
  it("dismissing stores no record and stops re-proposing the same value only", () => {
    const dismissed = dismissSuggestion(new Set<string>(), suggestion());
    expect([...dismissed]).toEqual(["pull-up|max-reps|13"]);
    expect(value(suggestRecords(existing, [res("max-reps", "Pull-up", 13)], dismissed))).toEqual([]);
    expect(value(suggestRecords(existing, [res("max-reps", "Pull-up", 14)], dismissed))).toHaveLength(1);
    expect(existing).toHaveLength(1);
  });
  it("dismissing does not mutate the previous set", () => {
    const before: ReadonlySet<string> = new Set<string>();
    dismissSuggestion(before, suggestion());
    expect(before.size).toBe(0);
  });
});

describe("bestBySubject", () => {
  it("one current record per subject and kind with the history oldest first", () => {
    const records = [
      rec("c", "max-reps", "Pull-up", 12, "2026-09-01"),
      rec("a", "max-reps", "Pull-up", 8, "2026-03-01"),
      rec("b", "max-reps", "Pull-up", 10, "2026-06-01"),
      rec("t1", "best-time", "5 km", 1400, "2026-04-01"),
      rec("t2", "best-time", "5 km", 1325, "2026-08-01"),
      rec("t3", "best-time", "5 km", 1350, "2026-09-15"),
    ];
    const out = bestBySubject(records);
    expect(out.map((o) => `${o.subject}/${o.kind}`)).toEqual(["5 km/best-time", "Pull-up/max-reps"]);
    expect(out[0]?.current.id).toBe("t2");
    expect(out[0]?.history.map((h) => h.id)).toEqual(["t1", "t2", "t3"]);
    expect(out[1]?.current.id).toBe("c");
    expect(out[1]?.history.map((h) => h.id)).toEqual(["a", "b", "c"]);
  });
  it("a tie keeps the earliest", () => {
    const out = bestBySubject([rec("late", "max-reps", "Dip", 10, "2026-06-01"), rec("early", "max-reps", "Dip", 10, "2026-01-01")]);
    expect(out[0]?.current.id).toBe("early");
  });
  it("the same subject with two kinds gives two entries", () => {
    expect(bestBySubject([rec("a", "max-reps", "Plank", 3), rec("b", "longest-hold", "Plank", 90)])).toHaveLength(2);
  });
  it("is empty for no records and does not touch its input", () => {
    expect(bestBySubject([])).toEqual([]);
    const input = Object.freeze([rec("b", "max-reps", "Dip", 10, "2026-06-01"), rec("a", "max-reps", "Dip", 12, "2026-01-01")]);
    expect(() => bestBySubject(input)).not.toThrow();
    expect(input.map((r) => r.id)).toEqual(["b", "a"]);
  });
});

describe("stored refusals", () => {
  const existing = [rec("r1", "max-reps", "Pull-up", 12)];
  const suggestion = (): RecordSuggestion => {
    const s = value(suggestRecords(existing, [res("max-reps", "Pull-up", 13)]))[0];
    if (s === undefined) throw new Error("no suggestion");
    return s;
  };
  it("make a set that hides the same value and nothing else", () => {
    const made = value(createRecordDismissal({ id: "d1", subject: " Pull-up ", kind: "max-reps", value: 13 }));
    expect(made).toEqual({ id: "d1", subject: "Pull-up", kind: "max-reps", value: 13 });
    const dismissed = dismissedKeys([made]);
    expect(value(suggestRecords(existing, [res("max-reps", "Pull-up", 13)], dismissed))).toEqual([]);
    expect(value(suggestRecords(existing, [res("max-reps", "Pull-up", 14)], dismissed))).toHaveLength(1);
  });

  it("agree with dismissSuggestion: the stored refusal of a suggestion gives the same key", () => {
    const s = suggestion();
    const stored = value(dismissalOf("d2", s));
    expect([...dismissedKeys([stored])]).toEqual([...dismissSuggestion(new Set<string>(), s)]);
  });

  it.each([
    ["a blank id", { id: " ", subject: "Pull-up", kind: "max-reps", value: 3 }, "invalid-id"],
    ["an unknown kind", { id: "d", subject: "Pull-up", kind: "max-speed", value: 3 }, "invalid-kind"],
    ["a blank subject", { id: "d", subject: "  ", kind: "max-reps", value: 3 }, "invalid-subject"],
    ["a zero value", { id: "d", subject: "Pull-up", kind: "max-reps", value: 0 }, "invalid-value"],
    ["a NaN value", { id: "d", subject: "Pull-up", kind: "max-reps", value: Number.NaN }, "invalid-value"],
  ])("refuses %s", (_name, input, error) => {
    expect(createRecordDismissal(input as never)).toEqual({ ok: false, error });
  });
});

describe("goals with a subject", () => {
  const rec = (id: string, kind: RecordKind, subject: string, v: number, d: string): PersonalRecord => {
    const unit: RecordUnit = kind === "max-reps" ? "reps" : kind === "max-load" ? "kg" : kind === "max-distance" ? "m" : "s";
    return value(createPersonalRecord({ id, kind, subject, value: v, unit, day: day(d) }));
  };
  const goal = (over: Partial<Goal> & Pick<Goal, "kind" | "direction" | "target" | "unit" | "startValue">): Goal =>
    value(createGoal({ id: "g", startDay: day("2026-03-01"), ...over }));

  it("a time goal on a distance reads the best time so far, in the goal's own unit (25:00 = 1500 s → 25 min)", () => {
    const g = goal({ kind: "time", direction: "decrease", target: 22, unit: "min", startValue: 26, subject: "5 km" });
    const values = goalValuesFromRecords(g, [
      rec("a", "best-time", "5 km", 1500, "2026-03-05"),
      rec("b", "best-time", "5 KM", 1560, "2026-03-09"),
      rec("c", "best-time", "10 km", 3000, "2026-03-06"),
    ]);
    // The slower 26:00 on the 9th does not replace the best: a goal follows the best result, not the latest.
    expect([...values]).toEqual([["2026-03-05", 25], ["2026-03-09", 25]]);
  });

  it("a load goal follows the highest load and a distance goal converts metres to km", () => {
    const load = goal({ kind: "load", direction: "increase", target: 100, unit: "kg", startValue: 60, subject: "Back squat" });
    expect([...goalValuesFromRecords(load, [rec("a", "max-load", "back squat", 80, "2026-03-02"), rec("b", "max-load", "Back squat", 70, "2026-03-03")])]).toEqual([["2026-03-02", 80], ["2026-03-03", 80]]);
    const dist = goal({ kind: "distance", direction: "increase", target: 21.1, unit: "km", startValue: 5, subject: "Long run" });
    expect([...goalValuesFromRecords(dist, [rec("a", "max-distance", "Long run", 12000, "2026-03-04")])]).toEqual([["2026-03-04", 12]]);
  });

  it("a result from before the goal started is where the goal stands on its first day, not lost", () => {
    const g = goal({ kind: "reps", direction: "increase", target: 20, unit: "reps", startValue: 10, subject: "Pull-up" });
    const values = goalValuesFromRecords(g, [rec("a", "max-reps", "Pull-up", 12, "2026-01-10"), rec("b", "max-reps", "Pull-up", 14, "2026-02-20"), rec("c", "max-reps", "Pull-up", 15, "2026-03-05")]);
    expect([...values]).toEqual([["2026-03-01", 14], ["2026-03-05", 15]]);
  });

  it("a time goal that increases is a hold: it reads the longest hold", () => {
    const g = goal({ kind: "time", direction: "increase", target: 60, unit: "s", startValue: 20, subject: "Plank" });
    expect(goalMeasure(g)).toEqual({ kind: "longest-hold", factor: 1 });
    expect([...goalValuesFromRecords(g, [rec("a", "longest-hold", "Plank", 45, "2026-03-04"), rec("b", "best-time", "Plank", 10, "2026-03-04")])]).toEqual([["2026-03-04", 45]]);
  });

  it("is not measurable without a subject, with an unknown unit or for kinds records do not carry", () => {
    expect(goalMeasure(goal({ kind: "load", direction: "increase", target: 100, unit: "kg", startValue: 60 }))).toBeNull();
    expect(goalMeasure(goal({ kind: "load", direction: "increase", target: 100, unit: "stone", startValue: 60, subject: "Squat" }))).toBeNull();
    expect(goalMeasure(goal({ kind: "custom", direction: "increase", target: 10, unit: "x", startValue: 1, subject: "Squat" }))).toBeNull();
    expect(goalValuesFromRecords(goal({ kind: "weight", direction: "decrease", target: 70, unit: "kg", startValue: 80 }), [rec("a", "max-load", "Squat", 80, "2026-03-02")]).size).toBe(0);
  });
});
