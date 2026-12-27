import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import { createWeighIn, type WeighIn } from "./checkin";
import { createDailyWellness } from "./wellness";
import {
  buildIcuUpdate,
  fromIntervals,
  icuDescriptionToWorkout,
  icuEventToRemote,
  icuKey,
  icuSport,
  icuTypeOf,
  workoutToIcuDescription,
  type IcuActivity,
  type IcuEvent,
  type IcuImportOptions,
  type IcuPayload,
  type IcuWellness,
} from "./intervalsicu";
import type { Result } from "./result";
import { parseScript, printScript, type IntervalStep, type Step } from "./script";
import { changeWorkout, createPlannedWorkout, mergeRemote, moveWorkout, type PlannedWorkout } from "./trainingplan";

// Synthetic fixtures only: invented ids, names and numbers.

const value = <T, E>(r: Result<T, E>): T => {
  if (!r.ok) throw new Error(`unexpected error: ${JSON.stringify(r.error)}`);
  return r.value;
};
const errorOf = <T, E>(r: Result<T, E>): E => {
  if (r.ok) throw new Error("expected an error");
  return r.error;
};

/** A copy without one optional key (exactOptionalPropertyTypes forbids setting it to undefined). */
const without = <T extends object, K extends keyof T>(x: T, key: K): Omit<T, K> => {
  const copy = { ...x };
  delete copy[key];
  return copy;
};

const idOf = (key: string): string => `id:${key}`;
const OPTIONS: IcuImportOptions = { idOf, importWeight: false, ownExternalIds: new Set(), weighIns: [] };
const EMPTY: IcuPayload = { events: [], activities: [], wellness: [] };

const event = (over: Partial<IcuEvent> = {}): IcuEvent => ({
  id: "9001",
  category: "WORKOUT",
  start_date_local: "2026-11-02T07:30:00",
  type: "Run",
  name: "Easy run",
  description: "- 10m Z2",
  ...over,
});

const activity = (over: Partial<IcuActivity> = {}): IcuActivity => ({
  id: "i5001",
  start_date_local: "2026-11-01T18:05:00",
  type: "Run",
  name: "Evening run",
  moving_time: 2400,
  elapsed_time: 2520,
  distance: 6200,
  total_elevation_gain: 40,
  average_heartrate: 148,
  calories: 410,
  source: "GARMIN_CONNECT",
  ...over,
});

const script = (description: string, type = "Run"): string | null => {
  const r = icuDescriptionToWorkout(description, type);
  if (!r.ok) return null;
  return r.value === null ? "" : printScript(r.value);
};

describe("sports", () => {
  it("maps only the certain intervals.icu types and keeps the others as given", () => {
    expect(icuSport("Run")).toEqual({ sport: "running", mapped: true });
    expect(icuSport(" VirtualRide ")).toEqual({ sport: "cycling", mapped: true });
    expect(icuSport("WeightTraining")).toEqual({ sport: "strength", mapped: true });
    expect(icuSport("Kitesurf")).toEqual({ sport: "Kitesurf", mapped: false });
    expect(icuSport("  ")).toBeNull();
    expect(icuSport(undefined)).toBeNull();
  });

  it("is not fooled by prototype names", () => {
    for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(icuSport(name)).toEqual({ sport: name, mapped: false });
      expect(icuTypeOf(name)).toBeNull();
    }
  });

  it("sends calisthenics and strength as WeightTraining, and a raw type as itself", () => {
    expect(icuTypeOf("calisthenics")).toBe("WeightTraining");
    expect(icuTypeOf("Strength")).toBe("WeightTraining");
    expect(icuTypeOf("running")).toBe("Run");
    expect(icuTypeOf("GravelRide")).toBe("GravelRide");
    expect(icuTypeOf("Kitesurf")).toBeNull();
  });
});

describe("description -> script", () => {
  it("translates steps, cues, repeats and section headers", () => {
    const description = ["Warmup", "- 15m Z2", "", "Main set 4x", "- Hard 3m 95% Pace", "- Easy 2m Z1", "", "Cooldown", "- 10m Z1"].join("\n");
    expect(script(description)).toBe(['15m Z2', '4x (', '  3m 95% pace "Hard"', '  2m Z1 "Easy"', ")", "10m Z1", ""].join("\n"));
  });

  it("translates distances to whole metres without floating-point drift", () => {
    expect(script("- 1.005km Z3")).toBe("1005mtr Z3\n");
    expect(script("- 2km Z2\n- 400mtr Z5")).toBe("2km Z2\n400mtr Z5\n");
    expect(script("- 1h1m1s Z2")).toBe("1h1m1s Z2\n");
  });

  it("reads a bare percentage as FTP only for cycling types", () => {
    expect(script("- 20m 75%", "Ride")).toBe("20m 75% ftp\n");
    expect(script("- 20m 75%", "Run")).toBeNull();
    expect(script("- 10m ramp 50-75%", "VirtualRide")).toBe("10m 50-75% ftp\n");
    expect(script("- 10m ramp 80-90% Pace", "Run")).toBe("10m 80-90% pace\n");
  });

  it("keeps opaque what is not certain", () => {
    const opaque = [
      "- 10m Z2 HR", // heart-rate zones: basis not expressible
      "- 10m Z2 Pace", // pace zones
      "- 10m 70% HR", // % of which heart rate?
      "- 10m 60-80%", // a range is not a ramp
      "- 10m 90rpm", // cadence
      "- 10m Z2 easy", // text after the target
      "Keep it relaxed", // free text
      "• 3x8 Pull-up", // strength lines
      "- 3x8 Pull-up",
      "3x", // a repeat without steps
      "- 5mi Z2", // miles
      "- 10' Z2", // shorthand minutes
      "Warmup", // headers only
    ];
    for (const d of opaque) expect(script(d), d).toBeNull();
  });

  it("an empty description is an empty script, not a gap", () => {
    expect(icuDescriptionToWorkout("", "Run")).toEqual({ ok: true, value: null });
    expect(icuDescriptionToWorkout(" \n\n ", "Run")).toEqual({ ok: true, value: null });
  });

  it("reports the line of the first gap", () => {
    expect(errorOf(icuDescriptionToWorkout("- 10m Z2\n- 10m Z2 HR", "Run")).line).toBe(2);
  });

  it("never throws and every translation parses in our language (hostile input)", () => {
    const pieces = fc.constantFrom("- ", "10m", "1.5km", "400mtr", "Z2", "Z9", "95%", "Pace", "ramp", "50-75%", "3x", "Warmup", "\n", "\n\n", " ", "HR", "x", "%", "-", "Hard");
    const text = fc.oneof(fc.string({ maxLength: 200 }), fc.array(pieces, { maxLength: 40 }).map((p) => p.join("")));
    fc.assert(
      fc.property(text, fc.constantFrom("Run", "Ride", undefined), (d, type) => {
        const r = icuDescriptionToWorkout(d, type);
        if (r.ok) {
          if (r.value !== null) expect(parseScript(printScript(r.value)).ok).toBe(true);
        } else {
          expect(r.error.line).toBeGreaterThanOrEqual(1);
          expect(r.error.detail.includes("\n")).toBe(false);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe("script -> description (inverse)", () => {
  const label = fc.array(fc.constantFrom("Hard", "Easy", "Float", "Strides", "Ripresa"), { minLength: 1, maxLength: 2 }).map((w) => w.join(" "));
  const duration = fc.oneof(
    fc.integer({ min: 1, max: 20000 }).map((seconds) => ({ seconds })),
    fc.integer({ min: 1, max: 99999 }).map((meters) => ({ meters })),
  );
  const target = fc.oneof(
    fc.constant(undefined),
    fc.integer({ min: 1, max: 7 }).map((z) => ({ target: { zone: z as 1 | 2 | 3 | 4 | 5 | 6 | 7 } })),
    fc.integer({ min: 1, max: 200 }).map((p) => ({ target: { percent: p, of: "pace" as const } })),
    fc.tuple(fc.integer({ min: 1, max: 200 }), fc.integer({ min: 1, max: 200 })).map(([a, b]) => ({ target: { percent: b, of: "pace" as const }, ramp: { from: a, to: b } })),
  );
  const interval: fc.Arbitrary<IntervalStep> = fc.record({ label: fc.option(label, { nil: undefined }), duration, target }).map((s) => ({
    kind: "interval",
    ...(s.label === undefined ? {} : { label: s.label }),
    duration: s.duration,
    ...(s.target === undefined ? {} : s.target),
  }));
  const step: fc.Arbitrary<Step> = fc.oneof(
    interval,
    fc.record({ times: fc.integer({ min: 1, max: 30 }), steps: fc.array(interval, { minLength: 1, maxLength: 4 }) }).map((r) => ({ kind: "repeat" as const, ...r })),
  );

  it("description(script) translates back to the same script", () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 6 }), (steps) => {
        const parsed = parseScript(printScript({ steps }));
        fc.pre(parsed.ok);
        const workout = value(parsed);
        const description = value(workoutToIcuDescription(workout, "Run"));
        const back = value(icuDescriptionToWorkout(description, "Run"));
        expect(back === null ? "" : printScript(back)).toBe(printScript(workout));
      }),
      { numRuns: 300 },
    );
  });

  it("refuses what has no certain form there", () => {
    const of = (text: string, type = "Run"): string | null => {
      const r = workoutToIcuDescription(value(parseScript(text)), type);
      return r.ok ? r.value : null;
    };
    expect(of("rest 90s")).toBeNull();
    expect(of("3x8 Pull-up")).toBeNull();
    expect(of("10m rpe 6")).toBeNull();
    expect(of("10m 70% hr")).toBeNull();
    expect(of("10m 70% ftp")).toBeNull();
    expect(of("10m 70% ftp", "Ride")).toBe("- 10m 70%");
    expect(of("# Title\n10m Z2")).toBeNull();
    expect(of('10m Z2 "two  spaces"')).toBeNull();
    expect(of('10m Z2 "lap 2"')).toBeNull();
    expect(of("2x (2x (1m Z5))")).toBeNull();
    expect(of("emom 10m (3x5 Push-up)")).toBeNull();
  });

  it("separates a repeat from the steps around it", () => {
    expect(value(workoutToIcuDescription(value(parseScript("10m Z2\n3x (1m Z5, 1m Z1)\n5m Z1")), "Run"))).toBe(
      ["- 10m Z2", "", "3x", "- 1m Z5", "- 1m Z1", "", "- 5m Z1"].join("\n"),
    );
  });
});

describe("events -> remote workouts", () => {
  it("converts a workout with time, translated script and declared duration", () => {
    const c = icuEventToRemote(event({ moving_time: 3000 }));
    expect(c.translated).toBe(true);
    expect(c.notes).toEqual([]);
    expect(c.remote).toEqual({ externalId: "9001", day: "2026-11-02", startTime: "07:30", title: "Easy run", sport: "running", script: "10m Z2\n", durationSeconds: 3000 });
  });

  it("treats midnight as no time and takes the exact script time when no duration is declared", () => {
    const c = icuEventToRemote(event({ start_date_local: "2026-11-02T00:00:00", description: "3x\n- 1m Z5\n- 1m Z1" }));
    expect(c.remote?.startTime).toBeUndefined();
    expect(c.remote?.durationSeconds).toBe(360);
  });

  it("never estimates the time of a distance step", () => {
    expect(icuEventToRemote(event({ description: "- 5km Z2" })).remote?.durationSeconds).toBeUndefined();
  });

  it("keeps an untranslatable description as the original text and says so", () => {
    const c = icuEventToRemote(event({ description: "- 10m Z2 HR" }));
    expect(c.translated).toBe(false);
    expect(c.remote?.script).toBe("- 10m Z2 HR");
    expect(c.notes.map((n) => n.reason)).toEqual(["script-opaque"]);
  });

  it("reports what is not a workout, a bad date, a missing type, a missing name and an unmapped sport", () => {
    expect(icuEventToRemote(event({ category: "RACE_A" })).notes[0]?.reason).toBe("not-a-workout");
    expect(icuEventToRemote(event({ start_date_local: "2026-02-30" })).notes[0]?.reason).toBe("invalid-date");
    expect(icuEventToRemote(event({ start_date_local: "2026-11-02T24:00:00" })).notes[0]?.reason).toBe("invalid-date");
    expect(icuEventToRemote(without(event(), "type")).notes[0]?.reason).toBe("no-sport");
    const c = icuEventToRemote(event({ name: " ", type: "Kitesurf" }));
    expect(c.remote?.title).toBe("Kitesurf");
    expect(c.notes.map((n) => n.reason)).toEqual(["sport-unmapped", "no-title"]);
  });

  it("feeds mergeRemote, and merging the same read twice changes nothing", () => {
    const read = fromIntervals({ ...EMPTY, events: [event(), event({ id: "9002", start_date_local: "2026-11-03" })] }, OPTIONS);
    const once = value(mergeRemote([], read.remoteWorkouts));
    const twice = value(mergeRemote(once.plan, read.remoteWorkouts));
    expect(once.plan).toHaveLength(2);
    expect(twice.plan).toEqual(once.plan);
    expect(twice.conflicts).toEqual([]);
  });
});

describe("activities", () => {
  it("converts with a deterministic id, the start minute and the pairing", () => {
    const read = fromIntervals({ ...EMPTY, activities: [activity({ paired_event_id: "9001" })] }, OPTIONS);
    expect(read.untranslated).toEqual([]);
    expect(read.activities).toEqual([
      {
        activity: {
          id: idOf(icuKey("activity", "i5001")),
          source: "intervals",
          sport: "running",
          day: "2026-11-01",
          startMinute: 18 * 60 + 5,
          durationSeconds: 2400,
          distanceMeters: 6200,
          elevationGainMeters: 40,
          avgHeartRate: 148,
          energyKcal: 410,
          externalId: "i5001",
        },
        name: "Evening run",
        pairedEventId: "9001",
        origin: "GARMIN_CONNECT",
      },
    ]);
  });

  it("does not count Sinew's own upload a second time", () => {
    const read = fromIntervals({ ...EMPTY, activities: [activity({ external_id: "local-session-7" })] }, { ...OPTIONS, ownExternalIds: new Set(["local-session-7"]) });
    expect(read.activities).toEqual([]);
    expect(read.untranslated.map((n) => n.reason)).toEqual(["echo-of-local-session"]);
  });

  it("drops an invalid optional field and keeps the activity", () => {
    const read = fromIntervals({ ...EMPTY, activities: [activity({ average_heartrate: 400, distance: -1 })] }, OPTIONS);
    expect(read.activities).toHaveLength(1);
    expect(read.activities[0]?.activity.avgHeartRate).toBeUndefined();
    expect(read.activities[0]?.activity.distanceMeters).toBeUndefined();
    expect(read.untranslated.map((n) => n.reason)).toEqual(["field-dropped", "field-dropped"]);
  });

  it("falls back to elapsed time, and without any duration reports it", () => {
    expect(fromIntervals({ ...EMPTY, activities: [without(activity(), "moving_time")] }, OPTIONS).activities[0]?.activity.durationSeconds).toBe(2520);
    const read = fromIntervals({ ...EMPTY, activities: [activity({ moving_time: 0, elapsed_time: 0 })] }, OPTIONS);
    expect(read.activities).toEqual([]);
    expect(read.untranslated.map((n) => n.reason)).toEqual(["no-duration"]);
  });

  it("refuses an activity whose id the caller cannot make", () => {
    const read = fromIntervals({ ...EMPTY, activities: [activity()] }, { ...OPTIONS, idOf: () => " " });
    expect(read.untranslated.map((n) => n.reason)).toEqual(["rejected"]);
  });
});

describe("wellness", () => {
  const day = (over: Partial<IcuWellness> = {}): IcuWellness => ({ id: "2026-11-01", weight: 71.4, steps: 9120, ...over });

  it("imports steps as a whole-day measured total, and weight only when switched on", () => {
    const off = fromIntervals({ ...EMPTY, wellness: [day()] }, OPTIONS);
    expect(off.weighIns).toEqual([]);
    expect(off.steps).toEqual([{ id: idOf(icuKey("wellness", "2026-11-01", "steps")), day: "2026-11-01", steps: 9120, source: "intervals", provenance: "measured", scope: "whole-day" }]);
    expect(off.untranslated.map((n) => n.reason)).toEqual(["weight-import-off"]);
    const on = fromIntervals({ ...EMPTY, wellness: [day()] }, { ...OPTIONS, importWeight: true });
    expect(on.weighIns).toEqual([{ id: idOf(icuKey("wellness", "2026-11-01", "weight")), day: "2026-11-01", weightKg: 71.4, source: "intervals" }]);
    expect(on.untranslated).toEqual([]);
  });

  it("lets the check-in win on a day that already has a weigh-in", () => {
    const mine: WeighIn = value(createWeighIn({ id: "w1", day: "2026-11-01" as IsoDate, weightKg: 70.9, source: "manual" }));
    const theirs: WeighIn = value(createWeighIn({ id: "w2", day: "2026-11-01" as IsoDate, weightKg: 71, source: "intervals" }));
    const kept = fromIntervals({ ...EMPTY, wellness: [day()] }, { ...OPTIONS, importWeight: true, weighIns: [mine] });
    expect(kept.weighIns).toEqual([]);
    expect(kept.untranslated.map((n) => n.reason)).toEqual(["weight-kept-local"]);
    // An earlier import from intervals.icu does not block the refresh: same key, same id.
    expect(fromIntervals({ ...EMPTY, wellness: [day()] }, { ...OPTIONS, importWeight: true, weighIns: [theirs] }).weighIns).toHaveLength(1);
  });

  it("reports body fat, zero or broken steps, invalid weight and values without a domain type", () => {
    const read = fromIntervals(
      { ...EMPTY, wellness: [day({ bodyFat: 8, steps: 0, restingHR: 48, sleepSecs: 27000 }), day({ id: "2026-11-02", weight: -3, steps: 12.5 }), day({ id: "nope" })] },
      { ...OPTIONS, importWeight: true },
    );
    expect(read.untranslated.map((n) => `${n.icuId}:${n.reason}`)).toEqual([
      "2026-11-01:body-fat-not-imported",
      "2026-11-01:zero-steps",
      "2026-11-02:invalid-weight",
      "2026-11-02:invalid-steps",
      "nope:invalid-date",
    ]);
    expect(read.wellness).toEqual([
      { id: idOf(icuKey("wellness", "2026-11-01", "wellness")), day: "2026-11-01", restingHeartRate: { value: 48, source: "intervals", provenance: "measured" }, sleepMinutes: { value: 450, source: "intervals", provenance: "measured" } },
    ]);
  });

  it("maps resting heart rate, HRV and measured sleep to a wellness entry with source intervals, HRV measure unspecified", () => {
    const read = fromIntervals({ ...EMPTY, wellness: [{ id: "2026-11-01", restingHR: 51, hrv: 62.5, sleepSecs: 26970 }] }, OPTIONS);
    expect(read.wellness).toEqual([
      {
        id: idOf(icuKey("wellness", "2026-11-01", "wellness")),
        day: "2026-11-01",
        restingHeartRate: { value: 51, source: "intervals", provenance: "measured" },
        hrv: { value: 62.5, source: "intervals", provenance: "measured", method: "unspecified" },
        sleepMinutes: { value: 450, source: "intervals", provenance: "measured" },
      },
    ]);
    expect(read.untranslated).toEqual([]);
  });

  it("rounds seconds of sleep to the nearest minute", () => {
    const minutes = (secs: number) => fromIntervals({ ...EMPTY, wellness: [{ id: "2026-11-01", sleepSecs: secs }] }, OPTIONS).wellness[0]?.sleepMinutes?.value;
    expect([minutes(29), minutes(30), minutes(89), minutes(90), minutes(27000)]).toEqual([undefined, 1, 1, 2, 450]);
  });

  it("treats zero as not recorded and leaves out an impossible value, keeping the rest of the day", () => {
    const read = fromIntervals({ ...EMPTY, wellness: [{ id: "2026-11-01", restingHR: 0, hrv: -4, sleepSecs: 99999999, steps: 8000 }, { id: "2026-11-02", restingHR: Number.NaN, hrv: 0 }] }, OPTIONS);
    expect(read.wellness).toEqual([]);
    expect(read.steps).toHaveLength(1);
    expect(read.untranslated.map((n) => `${n.icuId}:${n.reason}:${n.detail}`)).toEqual([
      "2026-11-01:zero-wellness:restingHR",
      "2026-11-01:invalid-wellness:hrv",
      "2026-11-01:invalid-wellness:sleepSecs",
      "2026-11-02:invalid-wellness:restingHR",
      "2026-11-02:zero-wellness:hrv",
    ]);
  });

  it("merges into the stored day: a typed value stays, the intervals.icu one becomes the alternative, the id is kept", () => {
    const stored = value(
      createDailyWellness({ id: "mine", day: "2026-11-01" as IsoDate, restingHeartRate: { value: 55, source: "user" }, sleepMinutes: { value: 400, source: "intervals" }, mood: { value: 4, source: "user" } }),
    );
    const read = fromIntervals({ ...EMPTY, wellness: [{ id: "2026-11-01", restingHR: 50, sleepSecs: 27000, hrv: 70 }] }, { ...OPTIONS, storedWellness: [stored] });
    expect(read.wellness).toHaveLength(1);
    const merged = read.wellness[0];
    expect(merged?.id).toBe("mine");
    expect(merged?.restingHeartRate).toEqual({ value: 55, source: "user", provenance: "user", alternative: { value: 50, source: "intervals", provenance: "measured" } });
    expect(merged?.sleepMinutes?.value).toBe(450);
    expect(merged?.hrv?.value).toBe(70);
    expect(merged?.mood?.value).toBe(4);
    expect(read.untranslated.map((n) => `${n.reason}:${n.detail}`)).toEqual(["wellness-kept-local:restingHeartRate"]);
    // Reading the same thing again changes nothing.
    const again = fromIntervals({ ...EMPTY, wellness: [{ id: "2026-11-01", restingHR: 50, sleepSecs: 27000, hrv: 70 }] }, { ...OPTIONS, storedWellness: read.wellness });
    expect(again.wellness).toEqual(read.wellness);
  });

  it("does not touch the weight and steps behaviour when wellness fields are present", () => {
    const read = fromIntervals({ ...EMPTY, wellness: [day({ restingHR: 50 })] }, { ...OPTIONS, importWeight: true });
    expect(read.weighIns).toHaveLength(1);
    expect(read.steps).toHaveLength(1);
  });
});

describe("whole payload", () => {
  const eventArb: fc.Arbitrary<IcuEvent> = fc.record(
    {
      id: fc.constantFrom("1", "2", "3", "constructor", "__proto__"),
      category: fc.constantFrom("WORKOUT", "RACE_A", "NOTE", ""),
      start_date_local: fc.constantFrom("2026-11-02", "2026-11-02T06:15:00", "2026-13-01", "", "2026-11-02T00:00"),
      type: fc.constantFrom("Run", "Ride", "Kitesurf", "", "toString"),
      name: fc.string({ maxLength: 10 }),
      description: fc.string({ maxLength: 60 }),
      moving_time: fc.oneof(fc.integer({ min: -10, max: 10000 }), fc.double()),
    },
    { requiredKeys: ["id", "category", "start_date_local"] },
  );
  const activityArb: fc.Arbitrary<IcuActivity> = fc.record(
    {
      id: fc.constantFrom("i1", "i2", "i3"),
      start_date_local: fc.constantFrom("2026-11-01T07:00:00", "2026-11-01", "bad"),
      type: fc.constantFrom("Run", "WeightTraining", ""),
      moving_time: fc.oneof(fc.integer({ min: -10, max: 10000 }), fc.double()),
      elapsed_time: fc.double(),
      distance: fc.double(),
      average_heartrate: fc.double(),
      calories: fc.double(),
      external_id: fc.constantFrom("own", "other"),
    },
    { requiredKeys: ["id", "start_date_local"] },
  );
  const wellnessArb: fc.Arbitrary<IcuWellness> = fc.record(
    { id: fc.constantFrom("2026-11-01", "2026-11-02", "x"), weight: fc.double(), steps: fc.oneof(fc.integer({ min: -5, max: 30000 }), fc.double()), bodyFat: fc.double(), restingHR: fc.oneof(fc.integer({ min: -5, max: 320 }), fc.double()), hrv: fc.double(), sleepSecs: fc.oneof(fc.integer({ min: -5, max: 100000 }), fc.double()) },
    { requiredKeys: ["id"] },
  );
  const payloadArb = fc.record({ events: fc.array(eventArb, { maxLength: 6 }), activities: fc.array(activityArb, { maxLength: 6 }), wellness: fc.array(wellnessArb, { maxLength: 6 }) });

  it("is deterministic, accounts for every item, and its output is accepted by mergeRemote", () => {
    fc.assert(
      fc.property(payloadArb, fc.boolean(), (payload, importWeight) => {
        const options: IcuImportOptions = { ...OPTIONS, importWeight, ownExternalIds: new Set(["own"]) };
        const a = fromIntervals(payload, options);
        expect(fromIntervals(payload, options)).toEqual(a);
        const converted = new Set([...a.remoteWorkouts.map((r) => `event:${r.externalId}`)]);
        for (const e of payload.events) expect(converted.has(`event:${e.id}`) || a.untranslated.some((n) => n.kind === "event" && n.icuId === e.id)).toBe(true);
        for (const x of payload.activities) {
          const made = a.activities.some((i) => i.activity.id === idOf(icuKey("activity", x.id)));
          expect(made || a.untranslated.some((n) => n.kind === "activity" && n.icuId === x.id)).toBe(true);
        }
        for (const n of a.untranslated) expect(n.detail.includes("\n")).toBe(false);
        expect(mergeRemote([], a.remoteWorkouts).ok).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it("keeps the first of duplicated ids and says so", () => {
    const read = fromIntervals({ ...EMPTY, events: [event(), event({ name: "Other" })] }, OPTIONS);
    expect(read.remoteWorkouts.map((r) => r.title)).toEqual(["Easy run"]);
    expect(read.untranslated.map((n) => n.reason)).toEqual(["duplicate"]);
  });
});

describe("buildIcuUpdate (body only, never sent)", () => {
  const imported = (e: IcuEvent): PlannedWorkout => {
    const merged = value(mergeRemote([], fromIntervals({ ...EMPTY, events: [e] }, OPTIONS).remoteWorkouts));
    const w = merged.plan[0];
    if (w === undefined) throw new Error("not imported");
    return w;
  };

  it("refuses a workout the user did not queue", () => {
    expect(errorOf(buildIcuUpdate(imported(event()), event())).code).toBe("not-queued");
  });

  it("after a move sends only the new start", () => {
    const e = event({ moving_time: 1800 });
    const plan = value(moveWorkout([imported(e)], `intervals:${e.id}`, "2026-11-04" as IsoDate, "18:00"));
    expect(value(buildIcuUpdate(plan[0] as PlannedWorkout, e))).toEqual({ kind: "update", eventId: "9001", body: { start_date_local: "2026-11-04T18:00:00" } });
  });

  it("sends a changed script in the intervals.icu syntax and a changed duration", () => {
    const e = event();
    const plan = value(changeWorkout([imported(e)], `intervals:${e.id}`, { script: "10m Z2\n4x (1m Z5, 1m Z1)\n", durationSeconds: 1080 }));
    expect(value(buildIcuUpdate(plan[0] as PlannedWorkout, e))).toEqual({
      kind: "update",
      eventId: "9001",
      body: { description: "- 10m Z2\n\n4x\n- 1m Z5\n- 1m Z1", moving_time: 1080 },
    });
  });

  it("sends an edited opaque text exactly as the user left it", () => {
    const e = event({ description: "- 10m Z2 HR" });
    const plan = value(changeWorkout([imported(e)], `intervals:${e.id}`, { script: "- 12m Z2 HR" }));
    expect(value(buildIcuUpdate(plan[0] as PlannedWorkout, e))).toEqual({ kind: "update", eventId: "9001", body: { description: "- 12m Z2 HR" } });
  });

  it("refuses a script that has no certain form there, an unmapped sport and a removed duration", () => {
    const e = event({ moving_time: 1800 });
    const w = imported(e);
    const id = `intervals:${e.id}`;
    const script = value(changeWorkout([w], id, { script: "3x8 Pull-up" }))[0] as PlannedWorkout;
    expect(errorOf(buildIcuUpdate(script, e)).code).toBe("script-not-representable");
    const sport = value(changeWorkout([w], id, { sport: "Kitesurf" }))[0] as PlannedWorkout;
    expect(errorOf(buildIcuUpdate(sport, e)).code).toBe("unmapped-sport");
    const queued: PlannedWorkout = { ...w, sync: "needs-send" };
    expect(errorOf(buildIcuUpdate(without(queued, "durationSeconds"), e)).code).toBe("duration-removed");
    expect(errorOf(buildIcuUpdate({ ...queued, durationSeconds: 1800.5 }, e)).code).toBe("duration-not-whole-seconds");
  });

  it("checks that previous is the same event", () => {
    const w: PlannedWorkout = { ...imported(event()), sync: "needs-send" };
    expect(errorOf(buildIcuUpdate(w)).code).toBe("missing-previous");
    expect(errorOf(buildIcuUpdate(w, event({ id: "1" }))).code).toBe("previous-mismatch");
    expect(errorOf(buildIcuUpdate(w, event({ category: "NOTE" }))).code).toBe("previous-unreadable");
  });

  it("builds a create body for a local workout", () => {
    const w = value(
      createPlannedWorkout({ id: "w-local", day: "2026-11-05" as IsoDate, title: "Bike", sport: "cycling", script: "20m 75% ftp\n", durationSeconds: 1200, source: "local", sync: "needs-send" }),
    );
    expect(value(buildIcuUpdate(w))).toEqual({
      kind: "create",
      body: { category: "WORKOUT", start_date_local: "2026-11-05T00:00:00", type: "Ride", name: "Bike", description: "- 20m 75%", moving_time: 1200 },
    });
    expect(errorOf(buildIcuUpdate(w, event())).code).toBe("previous-mismatch");
  });

  it("an untouched imported workout is unchanged for any event (property)", () => {
    const description = fc.oneof(fc.string({ maxLength: 40 }), fc.constantFrom("- 10m Z2", "3x\n- 1m Z5\n- 1m Z1", "- 5km Z2 HR", ""));
    fc.assert(
      fc.property(
        description,
        fc.constantFrom("Run", "Ride", "Kitesurf"),
        fc.constantFrom("2026-11-02", "2026-11-02T00:00:00", "2026-11-02T06:45:00", "2026-11-02T06:45:59"),
        fc.option(fc.integer({ min: 1, max: 20000 }), { nil: undefined }),
        (d, type, start, moving) => {
          const e = event({ description: d, type, start_date_local: start, ...(moving === undefined ? {} : { moving_time: moving }) });
          const w = imported(e);
          expect(value(buildIcuUpdate({ ...w, sync: "needs-send" }, e))).toEqual({ kind: "unchanged", eventId: e.id });
        },
      ),
      { numRuns: 300 },
    );
  });
});


describe("an empty step label", () => {
  it("has no intervals.icu form, because it would be read back as no label at all", () => {
    const r = workoutToIcuDescription({ steps: [{ kind: "interval", duration: { seconds: 1 }, label: "" }] }, "Run");
    expect(r.ok).toBe(false);
  });
});
