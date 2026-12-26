import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createDailyWellness, createWeighIn, moveWorkout, type IsoDate, type PlannedWorkout, type WeighIn } from "@sinew/domain";
import { icuKey } from "@sinew/domain/intervals-icu";
import { icuRecordId, icuToRecords, type IcuRecords, type IcuRecordsOptions } from "./icu-records";
import { createMemoryStore } from "./memory-store";
import { putRecord } from "./context";
import { makeContext, uuid as uuidOf } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { plannedWorkoutFromData, weighInFromData } from "./training-records";
import { dailyWellnessFromData } from "./wellness-records";

// Synthetic payloads only: invented ids, names and numbers, shaped like the intervals.icu API.

const OPTIONS: IcuRecordsOptions = { importWeight: true, ownExternalIds: new Set(), plan: [], weighIns: [] };

const events = [
  { id: 9001, category: "WORKOUT", start_date_local: "2026-11-02T07:30:00", type: "Run", name: "Easy run", description: "- 40m Z2", moving_time: 2400, icu_training_load: 35 },
  { id: 9002, category: "WORKOUT", start_date_local: "2026-11-04T00:00:00", type: "Run", name: "Hills", description: "- 10m Z2 HR\n- 6x 30s hill", moving_time: null },
  { id: 9003, category: "RACE_A", start_date_local: "2026-12-14T00:00:00", type: "Run", name: "City 10k" },
];
const activities = [
  { id: "i7001", start_date_local: "2026-11-01T18:05:00", type: "Run", moving_time: 2400, distance: 6200, average_heartrate: 148, calories: 410, source: "GARMIN_CONNECT", paired_event_id: 8999, icu_zone_times: [1, 2] },
  { id: "i7002", start_date_local: "2026-11-01T19:00:00", type: "WeightTraining", moving_time: 1800, external_id: "local-session-1" },
];
const wellness = [
  { id: "2026-11-01", weight: 71.4, steps: 9120, bodyFat: 18.5, restingHR: null },
  { id: "2026-11-02", weight: null, steps: 0 },
];

const must = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

function readBack(out: IcuRecords): { plan: PlannedWorkout[]; weighIns: WeighIn[] } {
  const plan: PlannedWorkout[] = [];
  const weighIns: WeighIn[] = [];
  for (const d of out.drafts) {
    if (d.collection === "planned_workouts") plan.push(must(plannedWorkoutFromData(JSON.parse(JSON.stringify(d.data)))));
    else weighIns.push(must(weighInFromData(JSON.parse(JSON.stringify(d.data)))));
  }
  return { plan, weighIns };
}

describe("icuToRecords", () => {
  it("turns a read into drafts for the existing bridges, keyed by the intervals.icu ids", () => {
    const out = must(icuToRecords({ events, activities, wellness }, { ...OPTIONS, ownExternalIds: new Set(["local-session-1"]) }));
    expect(out.quarantined).toEqual([]);
    expect(out.drafts.map((d) => `${d.collection}:${d.id}`)).toEqual([
      `planned_workouts:${icuRecordId(icuKey("event", "9001"))}`,
      `planned_workouts:${icuRecordId(icuKey("event", "9002"))}`,
      `weigh_ins:${icuRecordId(icuKey("wellness", "2026-11-01", "weight"))}`,
    ]);
    const { plan, weighIns } = readBack(out);
    expect(plan[0]).toMatchObject({ externalId: "9001", day: "2026-11-02", startTime: "07:30", sport: "running", script: "40m Z2\n", source: "intervals", sync: "in-sync" });
    // Not certainly our language: the original text, untouched.
    expect(plan[1]).toMatchObject({ externalId: "9002", script: "- 10m Z2 HR\n- 6x 30s hill" });
    expect(plan[1]?.startTime).toBeUndefined();
    expect(weighIns).toEqual([{ id: icuRecordId(icuKey("wellness", "2026-11-01", "weight")), day: "2026-11-01", weightKg: 71.4, source: "intervals" }]);
    expect(out.activities.map((a) => a.activity.id)).toEqual([icuRecordId(icuKey("activity", "i7001"))]);
    expect(out.activities[0]?.pairedEventId).toBe("8999");
    expect(out.steps.map((s) => [s.day, s.steps, s.scope])).toEqual([["2026-11-01", 9120, "whole-day"]]);
    expect(out.untranslated.map((n) => `${n.icuId}:${n.reason}`)).toEqual([
      "9002:script-opaque",
      "9003:not-a-workout",
      "i7002:echo-of-local-session",
      "2026-11-01:body-fat-not-imported",
      "2026-11-02:zero-steps",
    ]);
  });

  it("does not bring back a workout the person deleted here (its record is a tombstone)", () => {
    const deleted = icuRecordId(icuKey("event", "9001"));
    const out = must(icuToRecords({ events, activities, wellness }, { ...OPTIONS, deletedPlannedIds: new Set([deleted]) }));
    expect(out.drafts.map((d) => d.id)).not.toContain(deleted);
    expect(out.drafts.filter((d) => d.collection === "planned_workouts").map((d) => d.id)).toEqual([icuRecordId(icuKey("event", "9002"))]);
  });

  it("every draft is a valid record for the store", async () => {
    const ctx = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const out = must(icuToRecords({ events, activities, wellness }, OPTIONS));
    for (const d of out.drafts) expect((await putRecord(ctx, { collection: d.collection, id: d.id }, d.data)).ok).toBe(true);
  });

  it("is idempotent: the same read on top of its own result gives no drafts", () => {
    const first = must(icuToRecords({ events, activities, wellness }, OPTIONS));
    const stored = readBack(first);
    const second = must(icuToRecords({ events, activities, wellness }, { ...OPTIONS, plan: stored.plan, weighIns: stored.weighIns }));
    expect(second.drafts).toEqual([]);
    expect(second.conflicts).toEqual([]);
  });

  it("never overwrites a local change waiting to be sent: it is a conflict", () => {
    const stored = readBack(must(icuToRecords({ events }, OPTIONS))).plan;
    const id = icuRecordId(icuKey("event", "9001"));
    const moved = must(moveWorkout(stored, id, "2026-11-03" as IsoDate));
    const changedRemote = [{ ...events[0], name: "Easy run (edited there)" }];
    const out = must(icuToRecords({ events: changedRemote }, { ...OPTIONS, plan: moved }));
    expect(out.drafts).toEqual([]);
    expect(out.conflicts.map((c) => c.id)).toEqual([id]);
  });

  it("does not add an intervals.icu weight on a day the check-in already has one", () => {
    const mine = must(createWeighIn({ id: "00000000-0000-4000-8000-000000000001", day: "2026-11-01" as IsoDate, weightKg: 70.9, source: "manual" }));
    const out = must(icuToRecords({ wellness }, { ...OPTIONS, weighIns: [mine] }));
    expect(out.drafts).toEqual([]);
    expect(out.untranslated.map((n) => n.reason)).toContain("weight-kept-local");
  });

  it("quarantines bad items one by one, with a one-line reason and the original payload", () => {
    const bad = { id: { nested: true }, category: "WORKOUT", start_date_local: "2026-11-02" };
    const out = must(icuToRecords({ events: [bad, events[0]], activities: "oops", wellness: [{ id: "2026-11-01", steps: "many" }] }, OPTIONS));
    expect(out.drafts).toHaveLength(1);
    expect(out.quarantined.map((q) => [q.kind, q.index])).toEqual([
      ["events", 0],
      ["activities", null],
      ["wellness", 0],
    ]);
    expect(out.quarantined[0]?.payload).toEqual(bad);
    for (const q of out.quarantined) expect(q.reason.includes("\n")).toBe(false);
  });

  it("never throws on hostile responses, and everything it emits is a valid record (property)", () => {
    const anyJson = fc.jsonValue({ maxDepth: 3 });
    const eventish = fc.record(
      {
        id: fc.oneof(fc.integer(), fc.string({ maxLength: 8 }), anyJson),
        category: fc.oneof(fc.constant("WORKOUT"), anyJson),
        start_date_local: fc.oneof(fc.constantFrom("2026-11-02", "2026-11-02T06:00:00", "2026-02-30"), anyJson),
        type: fc.oneof(fc.constantFrom("Run", "Ride", "constructor"), anyJson),
        name: fc.oneof(fc.string({ maxLength: 12 }), anyJson),
        description: fc.oneof(fc.constantFrom("- 10m Z2", "3x\n- 1m Z5\n- 1m Z1", ""), fc.string({ maxLength: 40 }), anyJson),
        moving_time: fc.oneof(fc.integer({ min: -5, max: 9000 }), fc.double(), anyJson),
        __proto__: anyJson,
      },
      { requiredKeys: [] },
    );
    const response = fc.oneof(fc.array(fc.oneof(eventish, anyJson), { maxLength: 6 }), anyJson);
    fc.assert(
      fc.property(response, response, response, fc.boolean(), (e, a, w, importWeight) => {
        const out = icuToRecords({ events: e, activities: a, wellness: w }, { ...OPTIONS, importWeight });
        if (!out.ok) {
          expect(out.error.includes("\n")).toBe(false);
          return;
        }
        for (const d of out.value.drafts) {
          const schema = ALL_DOMAIN_COLLECTION_SCHEMAS[d.collection];
          expect(schema?.safeParse(d.data).success).toBe(true);
        }
        for (const q of out.value.quarantined) expect(q.reason.includes("\n")).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});

describe("icuToRecords: daily wellness", () => {
  const day = { id: "2026-11-03", restingHR: 51, hrv: 64.2, sleepSecs: 27000, steps: 5000 };
  const wellnessId = icuRecordId(icuKey("wellness", "2026-11-03", "wellness"));

  it("turns resting heart rate, HRV and measured sleep into one daily_wellness draft per day", () => {
    const out = must(icuToRecords({ wellness: [day, { id: "2026-11-04", restingHR: 0 }] }, OPTIONS));
    expect(out.quarantined).toEqual([]);
    expect(out.drafts.map((d) => `${d.collection}:${d.id}`)).toEqual([`daily_wellness:${wellnessId}`]);
    expect(out.drafts[0]?.data).toEqual({
      id: wellnessId,
      day: "2026-11-03",
      restingHeartRate: { value: 51, source: "intervals" },
      hrv: { value: 64.2, source: "intervals", method: "unspecified" },
      sleepMinutes: { value: 450, source: "intervals" },
    });
    expect(out.untranslated.map((n) => `${n.icuId}:${n.reason}`)).toEqual(["2026-11-04:zero-wellness"]);
    expect(out.steps.map((s) => s.steps)).toEqual([5000]);
  });

  it("is idempotent: the second read on top of the stored result gives no drafts", () => {
    const first = must(icuToRecords({ wellness: [day] }, OPTIONS));
    const stored = first.drafts.map((d) => must(dailyWellnessFromData(JSON.parse(JSON.stringify(d.data)))));
    const second = must(icuToRecords({ wellness: [day] }, { ...OPTIONS, wellness: stored }));
    expect(second.drafts).toEqual([]);
  });

  it("never overwrites a typed value: the draft keeps it and carries the intervals.icu one as alternative", () => {
    const typed = must(createDailyWellness({ id: uuidOf(5), day: "2026-11-03" as IsoDate, restingHeartRate: { value: 56, source: "user" }, mood: { value: 4, source: "user" } }));
    const out = must(icuToRecords({ wellness: [day] }, { ...OPTIONS, wellness: [typed] }));
    expect(out.drafts).toHaveLength(1);
    const back = must(dailyWellnessFromData(JSON.parse(JSON.stringify(out.drafts[0]?.data))));
    expect(back.id).toBe(typed.id);
    expect(back.restingHeartRate).toEqual({ value: 56, source: "user", provenance: "user", alternative: { value: 51, source: "intervals", provenance: "measured" } });
    expect(back.mood?.value).toBe(4);
    expect(back.sleepMinutes?.value).toBe(450);
    expect(out.untranslated.map((n) => n.reason)).toEqual(["wellness-kept-local"]);
  });

  it("quarantines a wellness item of the wrong shape and keeps the others", () => {
    const out = must(icuToRecords({ wellness: [{ id: "2026-11-03", restingHR: "fast" }, day] }, OPTIONS));
    expect(out.quarantined.map((q) => q.kind)).toEqual(["wellness"]);
    expect(out.drafts.map((d) => d.collection)).toEqual(["daily_wellness"]);
  });
});
