import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createGoal,
  createMealLogEntry,
  createPlannedWorkout,
  createQuantity,
  createWeighIn,
  GOAL_KINDS,
  WEIGH_IN_SOURCES,
  type Goal,
  type MealLogEntry,
  type PlannedWorkout,
  type PlanRef,
  type WeighIn,
} from "@sinew/domain";
import { DOMAIN_COLLECTION_SCHEMAS } from "./domain-records";
import { ingestRemote } from "./ingest";
import { createMemoryStore } from "./memory-store";
import { validateRecord } from "./record";
import { ALL_COLLECTION_NAMES } from "./test-support/collections";
import { makeContext, stamp, uuid } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { goalFromData, goalToData, MAX_SCRIPT_LENGTH, mealLogFromData, mealLogToData, plannedWorkoutFromData, plannedWorkoutToData, TRAINING_COLLECTION_SCHEMAS, weighInFromData, weighInToData } from "./training-records";
import { WORKOUT_SESSION_COLLECTION_SCHEMAS } from "./workout-session-records";

const RUNS = { numRuns: 250 };
const DAY0 = Date.UTC(2020, 0, 1);
const dayArb = fc.integer({ min: 0, max: 4000 }).map((n) => new Date(DAY0 + n * 86_400_000).toISOString().slice(0, 10));
const text = fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim() !== "" && s === s.trim());
/** JSON has no -0: it comes back as 0, which is the same number for the domain. */
const noNegZero = (x: number): number => (x === 0 ? 0 : x);
const viaJson = (x: unknown): unknown => JSON.parse(JSON.stringify(x));
const must = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};
const expectOneLine = (read: { ok: boolean; error?: string }): void => {
  expect(read.ok).toBe(false);
  expect(read.error).toBeTypeOf("string");
  expect(read.error?.includes("\n")).toBe(false);
};
/** A live row whose data.id, if the data has one, is the key (audit M4: they must agree). */
const row = (collection: string, id: string, data: unknown) => ({
  collection,
  id,
  data: data !== null && typeof data === "object" && "id" in data ? { ...data, id } : data,
  hlc: stamp(100),
  deleted: false,
});

// ---------------------------------------------------------------- weigh-ins

const weighIn = (patch: Partial<Parameters<typeof createWeighIn>[0]> = {}): WeighIn =>
  must(createWeighIn({ id: uuid(1), day: "2026-10-28" as never, weightKg: 72.4, source: "manual", ...patch }));

describe("weigh_ins: round trip through createWeighIn", () => {
  it("with and without the optional fields", () => {
    for (const w of [weighIn(), weighIn({ bodyFatPercent: 14.2, note: "after run", source: "scale" }), weighIn({ outOfProtocol: true })]) {
      expect(weighInFromData(viaJson(weighInToData(w)))).toEqual({ ok: true, value: w });
    }
  });

  it("holds for generated weigh-ins", () => {
    fc.assert(
      fc.property(
        dayArb,
        fc.double({ min: 0.1, max: 500, noNaN: true }),
        fc.option(fc.double({ min: 0, max: 100, noNaN: true }).map(noNegZero), { nil: undefined }),
        fc.constantFrom(...WEIGH_IN_SOURCES),
        fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
        (day, weightKg, bodyFatPercent, source, note) => {
          const w = weighIn({
            day: day as never,
            weightKg,
            source,
            ...(bodyFatPercent === undefined ? {} : { bodyFatPercent }),
            ...(note === undefined ? {} : { note }),
          });
          expect(weighInFromData(viaJson(weighInToData(w)))).toEqual({ ok: true, value: w });
        },
      ),
      { seed: 20261201, ...RUNS },
    );
  });
});

describe("weigh_ins: hostile data", () => {
  const good = weighInToData(weighIn()) as Record<string, unknown>;
  it.each([
    ["NaN weight", { weightKg: Number.NaN }],
    ["infinite weight", { weightKg: Number.POSITIVE_INFINITY }],
    ["zero weight", { weightKg: 0 }],
    ["weight as text", { weightKg: "72" }],
    ["a day that does not exist", { day: "2026-02-30" }],
    ["a day that is not a date", { day: "tomorrow" }],
    ["an uppercase id", { id: uuid(255).toUpperCase() }],
    ["an id that is not a uuid", { id: "abc" }],
    ["an unknown source", { source: "fitbit" }],
    ["body fat above 100", { bodyFatPercent: 101 }],
    ["negative body fat", { bodyFatPercent: -1 }],
    ["a note that is not text", { note: 5 }],
  ])("%s", (_l, patch) => expectOneLine(weighInFromData({ ...good, ...patch })));

  it("refuses non-objects", () => {
    for (const x of [null, undefined, 3, "x", []]) expect(weighInFromData(x).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- meal log

const qty = (amount: number, unit: "g" | "ml") => must(createQuantity(amount, unit));
const foodRef = (amount = 150): PlanRef => ({ kind: "food", foodId: uuid(2), quantity: qty(amount, "g") });
const entry = (patch: Partial<Parameters<typeof createMealLogEntry>[0]> = {}): MealLogEntry =>
  must(createMealLogEntry({ id: uuid(1), day: "2026-10-28" as never, slot: "dinner", ref: foodRef(), ...patch }));

describe("meal_log: round trip through createMealLogEntry", () => {
  it("food and recipe references, linked to the plan or not", () => {
    const entries = [
      entry(),
      entry({ plannedItemId: uuid(7) }),
      entry({ ref: { kind: "recipe", recipeId: uuid(3), servings: 1.5 }, plannedItemId: uuid(8) }),
    ];
    for (const e of entries) expect(mealLogFromData(viaJson(mealLogToData(e)))).toEqual({ ok: true, value: e });
  });

  it("holds for generated entries", () => {
    const refArb = fc.oneof(
      fc.tuple(fc.double({ min: 0.001, max: 5000, noNaN: true }), fc.constantFrom("g" as const, "ml" as const)).map(([a, u]): PlanRef => ({ kind: "food", foodId: uuid(2), quantity: qty(a, u) })),
      fc.double({ min: 0.01, max: 20, noNaN: true }).map((servings): PlanRef => ({ kind: "recipe", recipeId: uuid(3), servings })),
    );
    fc.assert(
      fc.property(dayArb, text, refArb, fc.option(fc.integer({ min: 1, max: 4000 }), { nil: undefined }), (day, slot, ref, link) => {
        const e = entry({ day: day as never, slot, ref, ...(link === undefined ? {} : { plannedItemId: uuid(link) }) });
        expect(mealLogFromData(viaJson(mealLogToData(e)))).toEqual({ ok: true, value: e });
      }),
      { seed: 20261202, ...RUNS },
    );
  });

  it("does not write a locked flag and ignores one it finds", () => {
    expect(mealLogToData(entry())).not.toHaveProperty("locked");
    const read = mealLogFromData({ ...(mealLogToData(entry()) as Record<string, unknown>), locked: true });
    expect(read).toEqual({ ok: true, value: entry() });
  });
});

describe("meal_log: hostile data", () => {
  const good = mealLogToData(entry({ plannedItemId: uuid(7) })) as Record<string, unknown>;
  it.each([
    ["a day that does not exist", { day: "2026-13-01" }],
    ["an empty slot", { slot: " " }],
    ["a food of zero quantity", { ref: { kind: "food", foodId: uuid(2), quantity: { amount: 0, unit: "g" } } }],
    ["NaN servings", { ref: { kind: "recipe", recipeId: uuid(3), servings: Number.NaN } }],
    ["an unknown kind of reference", { ref: { kind: "drink", id: uuid(2) } }],
    ["a food id in capitals", { ref: { kind: "food", foodId: uuid(255).toUpperCase(), quantity: { amount: 1, unit: "g" } } }],
    ["a plan link in capitals", { plannedItemId: uuid(255).toUpperCase() }],
    ["a plan link that is not an id", { plannedItemId: "" }],
    ["an uppercase id", { id: uuid(255).toUpperCase() }],
  ])("%s", (_l, patch) => expectOneLine(mealLogFromData({ ...good, ...patch })));
});

describe("meal_log: free energy eaten off the plan", () => {
  const free = (f: Parameters<typeof createMealLogEntry>[0]["free"]): MealLogEntry =>
    must(createMealLogEntry({ id: uuid(5), day: "2026-10-28" as never, slot: "snack", free: f as never }));

  it("round trips with the macros the person gave and without the others (unknown is left out, never 0)", () => {
    const only = free({ kcal: 640, source: "estimated" });
    const data = mealLogToData(only) as { free: Record<string, unknown> };
    expect(data.free).toEqual({ kcal: 640, source: "estimated" });
    expect(mealLogFromData(viaJson(data))).toEqual({ ok: true, value: only });
    const full = free({ kcal: 640, protein: 20, carbs: 80, fat: 0, source: "declared", label: "pizza" });
    expect(mealLogFromData(viaJson(mealLogToData(full)))).toEqual({ ok: true, value: full });
  });

  it("a free entry that fulfils a planned treat keeps the link through the record", () => {
    const linked = must(createMealLogEntry({ id: uuid(6), day: "2026-10-28" as never, slot: "dinner", free: { kcal: 800, source: "estimated" } as never, plannedItemId: uuid(7) }));
    expect(mealLogFromData(viaJson(mealLogToData(linked)))).toEqual({ ok: true, value: linked });
  });

  it("a record written before free energy existed still reads", () => {
    expect(mealLogFromData(viaJson(mealLogToData(entry())))).toEqual({ ok: true, value: entry() });
  });

  const good = mealLogToData(free({ kcal: 300, source: "declared" })) as Record<string, unknown>;
  it.each([
    ["zero kcal", { free: { kcal: 0, source: "declared" } }],
    ["a negative macro", { free: { kcal: 300, fat: -3, source: "declared" } }],
    ["an unknown source", { free: { kcal: 300, source: "ai" } }],
    ["both a food and free energy", { ref: { kind: "food", foodId: uuid(2), quantity: { amount: 1, unit: "g" } } }],
    ["a day that does not exist", { day: "2026-02-30" }],
  ])("refuses %s", (_l, patch) => expectOneLine(mealLogFromData({ ...good, ...patch })));

  it("refuses an entry with neither a food nor free energy", () => {
    const bare = { ...good };
    delete bare["free"];
    expectOneLine(mealLogFromData(bare));
  });
});

// ---------------------------------------------------------------- goals

const goal = (patch: Partial<Goal> = {}): Goal =>
  must(createGoal({ id: uuid(1), kind: "weight", direction: "decrease", target: 70, unit: "kg", startValue: 78, startDay: "2026-09-01" as never, ...patch }));

describe("goals: round trip through createGoal", () => {
  it("keeps the deadline and achievedOn", () => {
    const g = goal({ deadline: "2026-12-31" as never, achievedOn: "2026-11-15" as never });
    const back = goalFromData(viaJson(goalToData(g)));
    expect(back).toEqual({ ok: true, value: g });
    expect(back.ok && back.value.achievedOn).toBe("2026-11-15");
    expect(goalToData(goal())).not.toHaveProperty("achievedOn");
  });

  it("keeps the subject, and a goal stored before the field existed is read back without one", () => {
    const g = goal({ kind: "load", direction: "increase", target: 100, unit: "kg", startValue: 60, subject: "Back squat" });
    const stored = goalToData(g);
    expect(stored).toMatchObject({ subject: "Back squat" });
    expect(goalFromData(viaJson(stored))).toEqual({ ok: true, value: g });
    const legacy = { ...(viaJson(stored) as Record<string, unknown>) };
    delete legacy["subject"];
    const back = goalFromData(legacy);
    expect(back.ok && back.value).not.toHaveProperty("subject");
    expect(goalToData(goal())).not.toHaveProperty("subject");
    expectOneLine(goalFromData({ ...(viaJson(stored) as Record<string, unknown>), subject: "  " }));
  });

  it("holds for generated goals", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...GOAL_KINDS),
        fc.constantFrom("decrease" as const, "increase" as const),
        fc.double({ min: -1000, max: 1000, noNaN: true }).map(noNegZero),
        fc.double({ min: 0.5, max: 500, noNaN: true }),
        fc.constantFrom("kg", "%", "km", "reps"),
        fc.integer({ min: 0, max: 3000 }),
        fc.option(fc.integer({ min: 0, max: 900 }), { nil: undefined }),
        fc.option(fc.integer({ min: 0, max: 900 }), { nil: undefined }),
        (kind, direction, startValue, delta, unit, startOffset, deadlineOffset, achievedOffset) => {
          const at = (n: number) => new Date(DAY0 + n * 86_400_000).toISOString().slice(0, 10) as never;
          const g = goal({
            kind,
            direction,
            startValue,
            target: direction === "decrease" ? startValue - delta : startValue + delta,
            unit,
            startDay: at(startOffset),
            ...(deadlineOffset === undefined ? {} : { deadline: at(startOffset + deadlineOffset) }),
            ...(achievedOffset === undefined ? {} : { achievedOn: at(startOffset + achievedOffset) }),
          });
          expect(goalFromData(viaJson(goalToData(g)))).toEqual({ ok: true, value: g });
        },
      ),
      { seed: 20261203, ...RUNS },
    );
  });
});

describe("goals: hostile data", () => {
  const good = goalToData(goal({ deadline: "2026-12-31" as never })) as Record<string, unknown>;
  it.each([
    ["an unknown kind", { kind: "happiness" }],
    ["an unknown direction", { direction: "sideways" }],
    ["a direction that contradicts start and target", { direction: "increase" }],
    ["start equal to target", { startValue: 70 }],
    ["NaN target", { target: Number.NaN }],
    ["a blank unit", { unit: "  " }],
    ["a start day that does not exist", { startDay: "2026-02-30" }],
    ["a deadline that does not exist", { deadline: "2026-04-31" }],
    ["a deadline before the start", { deadline: "2026-08-01" }],
    ["achievedOn that does not exist", { achievedOn: "2026-00-10" }],
    ["achievedOn before the start", { achievedOn: "2026-08-01" }],
    ["an uppercase id", { id: uuid(255).toUpperCase() }],
  ])("%s", (_l, patch) => expectOneLine(goalFromData({ ...good, ...patch })));
});

// ---------------------------------------------------------------- planned workouts

const workout = (patch: Partial<Parameters<typeof createPlannedWorkout>[0]> = {}): PlannedWorkout =>
  must(createPlannedWorkout({ id: uuid(1), day: "2026-10-28" as never, title: "Threshold", sport: "Run", script: "10m 60%\n4x8m 95%", source: "local", sync: "local-only", ...patch }));

describe("planned_workouts: round trip through createPlannedWorkout", () => {
  it("minimal and full workouts", () => {
    const full = workout({ startTime: "06:30", durationSeconds: 3600, locked: true, source: "intervals", externalId: "icu-991", sync: "in-sync" });
    for (const w of [workout(), full]) expect(plannedWorkoutFromData(viaJson(plannedWorkoutToData(w)))).toEqual({ ok: true, value: w });
  });

  it("accepts a script of exactly the limit", () => {
    const w = workout({ script: "x".repeat(MAX_SCRIPT_LENGTH) });
    expect(plannedWorkoutFromData(viaJson(plannedWorkoutToData(w)))).toEqual({ ok: true, value: w });
  });

  it("holds for generated workouts", () => {
    const time = fc.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 })).map(([h, m]) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    fc.assert(
      fc.property(
        dayArb,
        fc.option(time, { nil: undefined }),
        text,
        text,
        fc.string({ maxLength: 300 }),
        fc.option(fc.double({ min: 1, max: 86_400, noNaN: true }), { nil: undefined }),
        fc.option(fc.boolean(), { nil: undefined }),
        fc.constantFrom("local" as const, "intervals" as const),
        fc.option(text, { nil: undefined }),
        fc.constantFrom("in-sync" as const, "needs-send" as const, "needs-delete-remote" as const, "local-only" as const),
        (day, startTime, title, sport, script, durationSeconds, locked, source, externalId, sync) => {
          const w = workout({
            day: day as never,
            title,
            sport,
            script,
            source,
            sync,
            ...(startTime === undefined ? {} : { startTime }),
            ...(durationSeconds === undefined ? {} : { durationSeconds }),
            ...(locked === undefined ? {} : { locked }),
            ...(externalId === undefined ? {} : { externalId }),
          });
          expect(plannedWorkoutFromData(viaJson(plannedWorkoutToData(w)))).toEqual({ ok: true, value: w });
        },
      ),
      { seed: 20261204, ...RUNS },
    );
  });
});

describe("planned_workouts: hostile data", () => {
  const good = plannedWorkoutToData(workout()) as Record<string, unknown>;
  it.each([
    ["a script over the limit", { script: "x".repeat(MAX_SCRIPT_LENGTH + 1) }],
    ["a script that is not text", { script: 12 }],
    ["a time of 25:99", { startTime: "25:99" }],
    ["a time without minutes", { startTime: "7" }],
    ["a day that does not exist", { day: "2026-02-30" }],
    ["an unknown source", { source: "garmin" }],
    ["an unknown sync state", { sync: "maybe" }],
    ["NaN duration", { durationSeconds: Number.NaN }],
    ["zero duration", { durationSeconds: 0 }],
    ["a blank external id", { externalId: "  " }],
    ["a blank title", { title: "" }],
    ["a blank sport", { sport: " " }],
    ["a locked flag that is not boolean", { locked: "yes" }],
    ["an uppercase id", { id: uuid(255).toUpperCase() }],
  ])("%s", (_l, patch) => expectOneLine(plannedWorkoutFromData({ ...good, ...patch })));
});

// ---------------------------------------------------------------- unknown fields

describe("fields written by a newer app version", () => {
  function check<T>(value: T, write: (v: T) => unknown, read: (d: unknown) => { ok: boolean; value?: T }): void {
    const data = { ...(write(value) as Record<string, unknown>), futureField: { a: 1 } };
    const back = read(data);
    expect(back).toEqual({ ok: true, value });
    expect(back.value === undefined ? undefined : write(back.value)).not.toHaveProperty("futureField");
  }

  it("are ignored on read and never written back", () => {
    check(weighIn(), weighInToData, weighInFromData);
    check(entry({ plannedItemId: uuid(7) }), mealLogToData, mealLogFromData);
    check(goal(), goalToData, goalFromData);
    check(workout(), plannedWorkoutToData, plannedWorkoutFromData);
  });
});

// ---------------------------------------------------------------- collection schemas and the data layer

describe("integration with validateRecord and ingestRemote", () => {
  const asObject = (d: unknown): Record<string, unknown> => d as Record<string, unknown>;
  const validByCollection = {
    weigh_ins: asObject(weighInToData(weighIn())),
    meal_log: asObject(mealLogToData(entry())),
    goals: asObject(goalToData(goal())),
    planned_workouts: asObject(plannedWorkoutToData(workout())),
  };

  it("registers exactly the four collections (the finished live sessions have their own registry), and the union keeps the existing five", () => {
    expect(Object.keys(TRAINING_COLLECTION_SCHEMAS).sort()).toEqual(["goals", "meal_log", "planned_workouts", "weigh_ins"]);
    expect(Object.keys(WORKOUT_SESSION_COLLECTION_SCHEMAS)).toEqual(["workout_sessions"]);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS).sort()).toEqual(ALL_COLLECTION_NAMES);
    expect(Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS).sort()).toEqual(ALL_COLLECTION_NAMES);
    expect(Object.keys(DOMAIN_COLLECTION_SCHEMAS)).toHaveLength(5);
  });

  it("validateRecord accepts a valid record, tolerates an extra field and says why it refuses", () => {
    for (const [collection, data] of Object.entries(validByCollection)) {
      expect(validateRecord(row(collection, uuid(1), data), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
      expect(validateRecord(row(collection, uuid(1), { ...data, extra: 1 }), ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
    }
    const bad = validateRecord(row("planned_workouts", uuid(1), { ...validByCollection.planned_workouts, startTime: "25:99" }), ALL_DOMAIN_COLLECTION_SCHEMAS);
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.error.startsWith("data:")).toBe(true);
      expect(bad.error).toContain("invalid-time");
      expect(bad.error).not.toContain("\n");
    }
  });

  it("a tombstone is not judged by the schema", () => {
    expect(validateRecord({ ...row("goals", uuid(1), null), deleted: true }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok).toBe(true);
  });

  it("ingestRemote quarantines invalid records with their original payload and applies the valid ones", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const badWeigh = row("weigh_ins", uuid(10), { ...validByCollection.weigh_ins, day: "2026-02-30" });
    const badGoal = row("goals", uuid(11), { ...validByCollection.goals, direction: "increase" });
    const badLog = row("meal_log", uuid(12), { ...validByCollection.meal_log, slot: "" });
    const badWorkout = row("planned_workouts", uuid(13), { ...validByCollection.planned_workouts, script: "x".repeat(MAX_SCRIPT_LENGTH + 1) });
    const goods = Object.entries(validByCollection).map(([c, d], i) => row(c, uuid(20 + i), d));

    const summary = await ingestRemote(ctx, [badWeigh, badGoal, badLog, badWorkout, ...goods], 8);
    expect(summary).toEqual({ ok: true, value: { applied: 4, ignored: 0, quarantined: 4 } });
    expect((await store.list("weigh_ins")).map((r) => r.id)).toEqual([uuid(20)]);

    const entries = await store.listQuarantine();
    expect(entries).toHaveLength(4);
    expect(entries.map((e) => e.payload)).toEqual([badWeigh, badGoal, badLog, badWorkout]);
    for (const e of entries) expect(e).toMatchObject({ source: "remote", code: "invalid-record" });
    expect(entries[1]?.reason).toContain("wrong-direction");
  });
});
