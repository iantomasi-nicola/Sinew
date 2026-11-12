import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate, type IsoDate } from "./calendar";
import { createPlannedWorkout, type PlannedWorkout } from "./trainingplan";
import { pairWorkouts, type DoneWorkout } from "./workoutpairing";

const day = (n: number): IsoDate => {
  const text = `2026-11-${String(10 + n).padStart(2, "0")}`;
  if (!isIsoDate(text)) throw new Error("bad day");
  return text;
};
const SPORTS = ["running", "cycling", "strength"] as const;

function plan(n: number, d: number, sport: string, startTime?: string, title = "Plan"): PlannedWorkout {
  const made = createPlannedWorkout({ id: `p${String(n).padStart(3, "0")}`, day: day(d), title, sport, script: "", source: "local", sync: "local-only", ...(startTime === undefined ? {} : { startTime }) });
  if (!made.ok) throw new Error(String(made.error));
  return made.value;
}
const done = (key: string, d: number, sport: string | undefined, minute?: number, title?: string): DoneWorkout => ({
  key,
  day: day(d),
  ...(sport === undefined ? {} : { sport }),
  ...(minute === undefined ? {} : { minute }),
  ...(title === undefined ? {} : { title }),
});

describe("pairWorkouts: worked examples", () => {
  it("two runs planned, one run done: the closest in time is covered, the other is not", () => {
    const morning = plan(1, 0, "running", "07:00");
    const evening = plan(2, 0, "running", "19:00");
    const result = pairWorkouts([evening, morning], [done("a:1", 0, "Running", 18 * 60 + 30)]);
    expect(result.pairs.map((p) => [p.planned.id, p.done?.key ?? null])).toEqual([
      ["p001", null],
      ["p002", "a:1"],
    ]);
    expect(result.extra).toEqual([]);
  });
  it("another sport, or another day, never covers a plan; it is extra", () => {
    const result = pairWorkouts([plan(1, 0, "running")], [done("a:1", 0, "cycling"), done("a:2", 1, "running")]);
    expect(result.pairs[0]?.done).toBeNull();
    expect(result.extra.map((e) => e.key)).toEqual(["a:1", "a:2"]);
  });
  it("a live session (no sport) covers a strength plan or a plan of the same title, not a run", () => {
    expect(pairWorkouts([plan(1, 0, "calisthenics")], [done("s:1", 0, undefined)]).pairs[0]?.done?.key).toBe("s:1");
    expect(pairWorkouts([plan(1, 0, "running", undefined, "Gara  ")], [done("s:1", 0, undefined, undefined, " gara")]).pairs[0]?.done?.key).toBe("s:1");
    expect(pairWorkouts([plan(1, 0, "running")], [done("s:1", 0, undefined)]).pairs[0]?.done).toBeNull();
  });
  it("without times the ids decide, and one done entry covers only one plan", () => {
    const result = pairWorkouts([plan(2, 0, "running"), plan(1, 0, "running")], [done("a:1", 0, "running")]);
    expect(result.pairs.map((p) => p.done?.key ?? null)).toEqual(["a:1", null]);
  });
});

interface PlanSpec {
  readonly n: number;
  readonly d: number;
  readonly sport: string;
  readonly t: number | undefined;
}
interface DoneSpec {
  readonly d: number;
  readonly sport: string | undefined;
  readonly m: number | undefined;
}

const planArb = fc.record({ n: fc.integer({ min: 0, max: 400 }), d: fc.integer({ min: 0, max: 3 }), sport: fc.constantFrom(...SPORTS), t: fc.option(fc.integer({ min: 0, max: 1439 }), { nil: undefined }) });
const doneArb = fc.record({ d: fc.integer({ min: 0, max: 3 }), sport: fc.option(fc.constantFrom<string>(...SPORTS, "RUNNING"), { nil: undefined }), m: fc.option(fc.integer({ min: 0, max: 1439 }), { nil: undefined }) });

const clock = (minutes: number): string => `${String((minutes - (minutes % 60)) / 60).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

function build(plans: readonly PlanSpec[], dones: readonly DoneSpec[]): { planned: PlannedWorkout[]; entries: DoneWorkout[] } {
  const seen = new Set<number>();
  const planned = plans.filter((p) => !seen.has(p.n) && seen.add(p.n)).map((p) => plan(p.n, p.d, p.sport, p.t === undefined ? undefined : clock(p.t)));
  const entries = dones.map((e, i) => done(`a:${String(i).padStart(3, "0")}`, e.d, e.sport, e.m));
  return { planned, entries };
}

describe("pairWorkouts: properties", () => {
  const input = fc.tuple(fc.array(planArb, { maxLength: 8 }), fc.array(doneArb, { maxLength: 8 }));

  it("is one-to-one, same-day and compatible; every plan and every entry is accounted for exactly once", () => {
    fc.assert(
      fc.property(input, ([plans, dones]) => {
        const { planned, entries } = build(plans, dones);
        const result = pairWorkouts(planned, entries);
        expect(result.pairs).toHaveLength(planned.length);
        const used = result.pairs.flatMap((p) => (p.done === null ? [] : [p.done.key]));
        expect(new Set(used).size).toBe(used.length);
        expect(used.length + result.extra.length).toBe(entries.length);
        for (const p of result.pairs) if (p.done !== null) expect(p.done.day).toBe(p.planned.day);
        expect(used.length).toBeLessThanOrEqual((planned.length < entries.length ? planned.length : entries.length));
      }),
    );
  });

  it("does not depend on the order of the inputs", () => {
    fc.assert(
      fc.property(input, ([plans, dones]) => {
        const { planned, entries } = build(plans, dones);
        expect(pairWorkouts([...planned].reverse(), [...entries].reverse())).toEqual(pairWorkouts(planned, entries));
      }),
    );
  });

  it("is maximal: no unpaired plan and no extra entry could still be paired", () => {
    fc.assert(
      fc.property(input, ([plans, dones]) => {
        const { planned, entries } = build(plans, dones);
        const result = pairWorkouts(planned, entries);
        for (const open of result.pairs.filter((p) => p.done === null)) {
          for (const entry of result.extra) {
            const could = open.planned.day === entry.day && (entry.sport === undefined ? open.planned.sport === "strength" : entry.sport.trim().toLowerCase() === open.planned.sport);
            expect(could).toBe(false);
          }
        }
      }),
    );
  });
});
