import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Activity } from "./activities";
import type { IsoDate } from "./calendar";
import type { Phase, SessionSet, SetOutcome, WorkoutSession } from "./liveworkout";
import type { PersonalRecord } from "./records";
import {
  PROFILE_FIELDS,
  RECAP_SECTIONS,
  profileShareModel,
  profileShareText,
  sessionRecordSuggestions,
  workoutRecapModel,
  workoutRecapText,
  type ProfileLabels,
  type RecapLabels,
  type RecapOptions,
  type RecapSection,
} from "./workoutrecap";
import type { Result } from "./result";

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}

const day = "2026-10-27" as IsoDate;

const recapLabels: RecapLabels = {
  activeTime: "Active",
  totalTime: "Total",
  pausedTime: "Paused",
  sets: "Sets",
  skippedSets: "Skipped",
  partialSets: "Partial",
  volume: "Volume",
  distance: "Distance",
  pace: "Pace",
  heartRate: "HR",
  elevation: "Climb",
  records: "Records",
  kgUnit: "kg",
  kmUnit: "km",
  paceUnit: "/km",
  bpmUnit: "bpm",
  metersUnit: "m",
  recordUnits: { reps: "reps", kg: "kg", s: "s", m: "m" },
};

const profileLabels: ProfileLabels = {
  title: "My profile",
  age: "Age",
  height: "Height",
  weight: "Weight",
  sports: "Sports",
  bodyweightBests: "Bodyweight bests",
  weightedBests: "Weighted bests",
  ageUnit: "y",
  heightUnit: "cm",
  weightUnit: "kg",
  recordUnits: { reps: "reps", kg: "kg", s: "s", m: "m" },
};

function set(index: number, label: string, kind: Phase["kind"], outcome: SetOutcome, result?: SessionSet["result"]): SessionSet {
  return { phase: { index, kind, label }, outcome, ...(result === undefined ? {} : { result }) };
}

function session(sets: readonly SessionSet[], over: Partial<WorkoutSession> = {}): WorkoutSession {
  const counts = { done: 0, skipped: 0, partial: 0, notDone: 0 };
  for (const s of sets) {
    if (s.outcome === "done") counts.done += 1;
    else if (s.outcome === "skipped") counts.skipped += 1;
    else if (s.outcome === "partial") counts.partial += 1;
    else counts.notDone += 1;
  }
  return {
    id: "internal-session-id",
    title: "Upper body",
    startedAtMs: 1_000_000,
    finishedAtMs: 4_000_000,
    activeSeconds: 2700,
    totalSeconds: 3000,
    pausedSeconds: 300,
    restSeconds: 600,
    pauses: [],
    closeReason: "completed",
    sets,
    counts,
    ...over,
  };
}

const SETS: readonly SessionSet[] = [
  set(0, "Pull-up", "set", "done", { reps: 8, loadKg: 10 }),
  set(1, "Pull-up", "set", "done", { reps: 6, loadKg: 12.5 }),
  set(2, "Push-up", "set", "done", { reps: 20 }),
  set(3, "Dip", "set", "partial", { reps: 5, loadKg: 20 }),
  set(4, "Dip", "set", "skipped"),
  set(5, "Plank", "hold", "done", { seconds: 60 }),
];

const run: Activity = { id: "act-secret-id", source: "watch", sport: "Run", day, durationSeconds: 3000, distanceMeters: 10000, avgHeartRate: 150, elevationGainMeters: 120 };

function rec(id: string, kind: PersonalRecord["kind"], subject: string, v: number, unit: PersonalRecord["unit"], d = "2026-09-01"): PersonalRecord {
  return { id, kind, subject, value: v, unit, day: d as IsoDate };
}

const existing: readonly PersonalRecord[] = [
  rec("r1", "max-load", "Pull-up", 10, "kg"),
  rec("r2", "max-reps", "Push-up", 20, "reps"),
  rec("r3", "longest-hold", "Plank", 45, "s"),
];

const base: RecapOptions = { include: RECAP_SECTIONS, day, decimals: 1, decimalSeparator: ",", records: existing };

describe("workoutRecapModel", () => {
  it("builds every section from a session and an activity, with numbers checked by hand", () => {
    const m = value(workoutRecapModel({ session: session(SETS), activity: run }, base));
    expect(m.visibleSections).toEqual([...RECAP_SECTIONS]);
    expect(m.title).toBe("Upper body");
    expect(m.day).toBe(day);
    expect(m.duration).toMatchObject({ activeSeconds: 2700, totalSeconds: 3000, pausedSeconds: 300, activeText: "45:00", totalText: "50:00", pausedText: "5:00" });
    expect(m.sets).toEqual({ done: 4, skipped: 1, partial: 1, notDone: 0, total: 6 });
    // 8*10 + 6*12.5 + 5*20 = 80 + 75 + 100 = 255; push-up has no load, so it is not counted (and not 0).
    expect(m.volume).toEqual({ kg: 255, text: "255,0", countedSets: 3, uncountedSets: 1 });
    expect(m.distance).toEqual({ meters: 10000, kmText: "10,0" });
    // 3000 s over 10 km = 300 s/km = 5:00
    expect(m.pace).toEqual({ secondsPerKm: 300, text: "5:00", provenance: "derived" });
    expect(m.heartRate).toEqual({ avgBpm: 150, text: "150", provenance: "measured" });
    expect(m.elevation).toEqual({ gainMeters: 120, text: "120" });
    expect(m.records?.map((r) => [r.subject, r.kind, r.value, r.previousBest, r.improvement, r.text, r.improvementText])).toEqual([
      ["Pull-up", "max-load", 12.5, 10, 2.5, "12,5", "2,5"],
      ["Plank", "longest-hold", 60, 45, 15, "60", "15"],
    ]);
  });

  it("shows nothing unless it is ticked", () => {
    const m = value(workoutRecapModel({ session: session(SETS), activity: run }, { ...base, include: [] }));
    expect(m).toEqual({ visibleSections: [] });
    const some = value(workoutRecapModel({ session: session(SETS), activity: run }, { ...base, include: ["distance", "title"] }));
    expect(Object.keys(some).sort()).toEqual(["distance", "title", "visibleSections"]);
    expect(some.visibleSections).toEqual(["title", "distance"]);
  });

  it("leaves out what is missing instead of showing 0", () => {
    const bare = session([set(0, "Squat", "set", "done", { reps: 5 }), set(1, "Squat", "set", "not-done")]);
    const m = value(workoutRecapModel({ session: bare }, { ...base, include: RECAP_SECTIONS, records: [] }));
    expect(m.volume).toBeUndefined();
    expect(m.distance).toBeUndefined();
    expect(m.pace).toBeUndefined();
    expect(m.heartRate).toBeUndefined();
    expect(m.records).toBeUndefined();
    const onlyActivity = value(workoutRecapModel({ activity: { ...run, avgHeartRate: undefined as never } }, { ...base }));
    expect(onlyActivity.sets).toBeUndefined();
    expect(onlyActivity.duration).toMatchObject({ activeSeconds: null, totalSeconds: 3000, totalText: "50:00", pausedText: null });
  });

  it("does not compute a pace for a very short distance, and never announces a first result", () => {
    const m = value(workoutRecapModel({ activity: { ...run, distanceMeters: 50 } }, base));
    expect(m.pace).toBeUndefined();
    expect(m.distance?.kmText).toBe("0,1");
    const first = value(workoutRecapModel({ session: session(SETS) }, { ...base, records: [] }));
    expect(first.records).toBeUndefined();
  });

  it("honours the dismissed suggestions", () => {
    const m = value(workoutRecapModel({ session: session(SETS) }, { ...base, dismissed: new Set(["pull-up|max-load|12.5"]) }));
    expect(m.records?.map((r) => r.subject)).toEqual(["Plank"]);
  });

  it("never carries ids, notes or keys", () => {
    const m = value(workoutRecapModel({ session: session(SETS), activity: run }, base));
    const text = JSON.stringify(m);
    expect(text).not.toContain("internal-session-id");
    expect(text).not.toContain("act-secret-id");
  });

  it("rejects bad input with a named error", () => {
    expect(workoutRecapModel({}, base)).toEqual({ ok: false, error: "invalid-source" });
    expect(workoutRecapModel({ session: session(SETS) }, { ...base, day: undefined as never, include: [] })).toEqual({ ok: false, error: "missing-day" });
    expect(workoutRecapModel({ session: session(SETS) }, { ...base, day: "2026-13-40" as IsoDate })).toEqual({ ok: false, error: "invalid-day" });
    expect(workoutRecapModel({ session: session(SETS) }, { ...base, include: ["nope" as RecapSection] })).toEqual({ ok: false, error: "invalid-selection" });
    expect(workoutRecapModel({ session: session(SETS) }, { ...base, decimals: 7 })).toEqual({ ok: false, error: "invalid-decimals" });
    expect(workoutRecapModel({ session: session(SETS) }, { ...base, decimalSeparator: ";" as never })).toEqual({ ok: false, error: "invalid-separator" });
    expect(workoutRecapModel({ session: session(SETS, { totalSeconds: Number.NaN }) }, base)).toEqual({ ok: false, error: "invalid-session" });
    expect(workoutRecapModel({ activity: { ...run, durationSeconds: 0 } }, base)).toEqual({ ok: false, error: "invalid-activity" });
    expect(workoutRecapModel({ session: session(SETS) }, { ...base, records: [rec("x", "max-load", "Pull-up", 10, "reps" as never)] })).toEqual({ ok: false, error: "invalid-records" });
  });

  it("cleans the title to one short line", () => {
    const m = value(workoutRecapModel({ session: session(SETS, { title: `  Leg\n\tday ${"x".repeat(200)}` }) }, { ...base, include: ["title"] }));
    expect(m.title?.startsWith("Leg day x")).toBe(true);
    expect(m.title?.length).toBeLessThanOrEqual(80);
    expect(m.title).not.toMatch(/\s{2}|\n/u);
    const blank = value(workoutRecapModel({ session: session(SETS, { title: "   " }) }, { ...base, include: ["title"] }));
    expect(blank.visibleSections).toEqual([]);
  });
});

describe("workoutRecapText", () => {
  it("writes the short text from the labels", () => {
    const m = value(workoutRecapModel({ session: session(SETS), activity: run }, base));
    expect(value(workoutRecapText(m, recapLabels))).toBe(
      [
        "Upper body · 2026-10-27",
        "Active: 45:00",
        "Paused: 5:00",
        "Sets: 4/6",
        "Skipped: 1",
        "Partial: 1",
        "Volume: 255,0 kg",
        "Distance: 10,0 km",
        "Pace: 5:00 /km",
        "HR: 150 bpm",
        "Climb: 120 m",
        "Records:",
        "- Pull-up: 12,5 kg",
        "- Plank: 60 s",
      ].join("\n"),
    );
  });

  it("is empty for an empty model and uses the dot for the other style", () => {
    expect(value(workoutRecapText({ visibleSections: [] }, recapLabels))).toBe("");
    const m = value(workoutRecapModel({ activity: run }, { ...base, decimalSeparator: ".", include: ["distance", "duration"] }));
    expect(value(workoutRecapText(m, recapLabels))).toBe("Total: 50:00\nDistance: 10.0 km");
  });

  it("refuses labels that are not text", () => {
    const m = value(workoutRecapModel({ activity: run }, base));
    expect(workoutRecapText(m, { ...recapLabels, kgUnit: 3 as never })).toEqual({ ok: false, error: "invalid-text" });
  });
});

describe("profileShareModel", () => {
  const bests: readonly PersonalRecord[] = [
    rec("a", "max-reps", "Pull-up", 12, "reps", "2026-01-01"),
    rec("b", "max-reps", "Pull-up", 15, "reps", "2026-05-01"),
    rec("c", "max-reps", "Dip", 25, "reps"),
    rec("d", "max-load", "Pull-up", 30, "kg"),
    rec("e", "max-load", "Dip", 40.5, "kg"),
    rec("f", "best-time", "5 km", 1500, "s"),
  ];
  const profile = { firstName: " Ada ", lastName: "Rossi", ageYears: 34, heightCm: 178.5, weightKg: 72.45, sports: ["Running", "running", " Calisthenics ", ""] };
  const all = { include: PROFILE_FIELDS, decimals: 1, decimalSeparator: "," as const };

  it("holds only what the user ticked and fills it from provided data", () => {
    const m = value(profileShareModel(profile, bests, all));
    expect(m.visibleFields).toEqual([...PROFILE_FIELDS]);
    expect(m.name).toBe("Ada Rossi");
    expect(m.age).toEqual({ years: 34, text: "34" });
    expect(m.height).toEqual({ cm: 178.5, text: "178,5" });
    expect(m.weight).toEqual({ kg: 72.45, text: "72,5" });
    expect(m.sports).toEqual(["Running", "Calisthenics"]);
    expect(m.bodyweightBests?.map((b) => [b.subject, b.value, b.text])).toEqual([["Dip", 25, "25"], ["Pull-up", 15, "15"]]);
    expect(m.weightedBests?.map((b) => [b.subject, b.value, b.text])).toEqual([["Dip", 40.5, "40,5"], ["Pull-up", 30, "30"]]);
    expect(JSON.stringify(m)).not.toMatch(/"id"|best-time|5 km/u);
    expect(value(profileShareModel(profile, bests, { ...all, include: [] }))).toEqual({ visibleFields: [] });
  });

  it("filters the exercises and leaves out empty fields", () => {
    const m = value(profileShareModel({ firstName: "Ada" }, bests, { ...all, subjects: ["pull-UP "] }));
    expect(m.visibleFields).toEqual(["name", "bodyweightBests", "weightedBests"]);
    expect(m.bodyweightBests?.map((b) => b.subject)).toEqual(["Pull-up"]);
    expect(m.age).toBeUndefined();
    expect(value(profileShareModel({}, [], all))).toEqual({ visibleFields: [] });
  });

  it("refuses impossible values only for ticked fields", () => {
    expect(profileShareModel({ ageYears: -1 }, [], { ...all, include: ["age"] })).toEqual({ ok: false, error: "invalid-profile" });
    expect(profileShareModel({ ageYears: -1 }, [], { ...all, include: ["height"] }).ok).toBe(true);
    expect(profileShareModel({ heightCm: 5 }, [], { ...all, include: ["height"] })).toEqual({ ok: false, error: "invalid-profile" });
    expect(profileShareModel({ weightKg: 0 }, [], { ...all, include: ["weight"] })).toEqual({ ok: false, error: "invalid-profile" });
    expect(profileShareModel({}, [], { ...all, include: ["x" as never] })).toEqual({ ok: false, error: "invalid-selection" });
    expect(profileShareModel({}, [], { ...all, decimals: -1 })).toEqual({ ok: false, error: "invalid-decimals" });
  });

  it("writes the text from the labels", () => {
    const m = value(profileShareModel(profile, bests, { ...all, decimalSeparator: "." }));
    expect(value(profileShareText(m, profileLabels))).toBe(
      [
        "My profile",
        "Ada Rossi",
        "Age: 34 y",
        "Height: 178.5 cm",
        "Weight: 72.5 kg",
        "Sports: Running, Calisthenics",
        "Bodyweight bests:",
        "- Dip: 25 reps",
        "- Pull-up: 15 reps",
        "Weighted bests:",
        "- Dip: 40.5 kg",
        "- Pull-up: 30 kg",
      ].join("\n"),
    );
    expect(value(profileShareText({ visibleFields: [] }, profileLabels))).toBe("My profile");
    expect(profileShareText(m, { ...profileLabels, title: 1 as never })).toEqual({ ok: false, error: "invalid-text" });
  });
});

// ---------------------------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------------------------

const outcome = fc.constantFrom<SetOutcome>("done", "skipped", "partial", "not-done");
const label = fc.constantFrom("Pull-up", "Dip", "Squat", "Plank");
const setArb: fc.Arbitrary<SessionSet> = fc
  .record({
    index: fc.nat(50),
    kind: fc.constantFrom<Phase["kind"]>("set", "hold", "interval"),
    label,
    outcome,
    reps: fc.option(fc.integer({ min: 0, max: 50 }), { nil: undefined }),
    loadKg: fc.option(fc.integer({ min: 0, max: 400 }).map((n) => n / 4), { nil: undefined }),
    seconds: fc.option(fc.integer({ min: 0, max: 600 }), { nil: undefined }),
  })
  .map((r) => {
    const result = { ...(r.reps === undefined ? {} : { reps: r.reps }), ...(r.loadKg === undefined ? {} : { loadKg: r.loadKg }), ...(r.seconds === undefined ? {} : { seconds: r.seconds }) };
    return set(r.index, r.label, r.kind, r.outcome, Object.keys(result).length === 0 ? undefined : result);
  });

const sessionArb = fc.record({ sets: fc.array(setArb, { maxLength: 12 }), active: fc.integer({ min: 0, max: 20000 }), paused: fc.integer({ min: 0, max: 3000 }) }).map(({ sets, active, paused }) =>
  session(sets, { activeSeconds: active, pausedSeconds: paused, totalSeconds: active + paused, startedAtMs: 0, finishedAtMs: (active + paused) * 1000, restSeconds: 0 }),
);

const activityArb = fc.record({
  durationSeconds: fc.integer({ min: 1, max: 40000 }),
  distanceMeters: fc.option(fc.integer({ min: 0, max: 60000 }), { nil: undefined }),
  avgHeartRate: fc.option(fc.integer({ min: 30, max: 250 }), { nil: undefined }),
  elevationGainMeters: fc.option(fc.integer({ min: 0, max: 3000 }), { nil: undefined }),
}).map((r): Activity => ({
  id: "a",
  source: "watch",
  sport: "Run",
  day,
  durationSeconds: r.durationSeconds,
  ...(r.distanceMeters === undefined ? {} : { distanceMeters: r.distanceMeters }),
  ...(r.avgHeartRate === undefined ? {} : { avgHeartRate: r.avgHeartRate }),
  ...(r.elevationGainMeters === undefined ? {} : { elevationGainMeters: r.elevationGainMeters }),
}));

const includeArb = fc.subarray([...RECAP_SECTIONS]);
const styleArb = fc.record({ decimals: fc.integer({ min: 0, max: 3 }), decimalSeparator: fc.constantFrom("," as const, "." as const) });

function numbersIn(v: unknown): number[] {
  if (typeof v === "number") return [v];
  if (typeof v !== "object" || v === null) return [];
  return Object.values(v).flatMap(numbersIn);
}

describe("properties", () => {
  it("recap: no NaN or negative, excluded sections absent, deterministic, inputs untouched", () => {
    fc.assert(
      fc.property(sessionArb, activityArb, includeArb, styleArb, (s, a, include, style) => {
        const before = JSON.stringify([s, a]);
        const options: RecapOptions = { include, day, records: existing, ...style };
        const r1 = workoutRecapModel({ session: s, activity: a }, options);
        const r2 = workoutRecapModel({ session: s, activity: a }, options);
        expect(r1).toEqual(r2);
        expect(JSON.stringify([s, a])).toBe(before);
        const m = value(r1);
        for (const section of RECAP_SECTIONS) {
          if (!include.includes(section)) expect(m.visibleSections).not.toContain(section);
        }
        const keys = Object.keys(m).filter((k) => k !== "visibleSections");
        const sectionKey: Record<string, RecapSection> = { title: "title", day: "date", duration: "duration", sets: "sets", volume: "volume", distance: "distance", pace: "pace", heartRate: "heartRate", elevation: "elevation", records: "records" };
        expect(keys.map((k) => sectionKey[k]).sort()).toEqual([...m.visibleSections].sort());
        const text = value(workoutRecapText(m, recapLabels));
        expect(text).not.toMatch(/NaN|Infinity|undefined|null/u);
        expect(text).not.toMatch(/: -\d/u);
        for (const n of numbersIn(m)) expect(n).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("recap: volume equals an independent sum and is null when nothing has both numbers", () => {
    fc.assert(
      fc.property(sessionArb, (s) => {
        const m = value(workoutRecapModel({ session: s }, { include: ["volume"], day, decimals: 0, decimalSeparator: "." }));
        // Second road: group strength sets by exercise label and sum per group.
        const groups = new Map<string, number>();
        let counted = 0;
        for (const x of s.sets) {
          if (x.phase.kind !== "set" || (x.outcome !== "done" && x.outcome !== "partial")) continue;
          const reps = x.result?.reps ?? 0;
          const load = x.result?.loadKg ?? 0;
          if (reps > 0 && load > 0) {
            groups.set(x.phase.label ?? "", (groups.get(x.phase.label ?? "") ?? 0) + load * reps);
            counted += 1;
          }
        }
        const expected = [...groups.values()].reduce((a, b) => a + b, 0);
        if (counted === 0) expect(m.volume).toBeUndefined();
        else {
          expect(m.volume?.kg).toBe(expected);
          expect(m.volume?.countedSets).toBe(counted);
        }
      }),
    );
  });

  it("recap: duration texts match a second way of writing h:mm:ss", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 80000 }), (secs) => {
        const m = value(workoutRecapModel({ activity: { id: "a", source: "manual", sport: "Run", day, durationSeconds: secs } }, { include: ["duration"], decimals: 0, decimalSeparator: "." }));
        const h = (secs - (secs % 3600)) / 3600;
        const mm = (secs % 3600 - (secs % 60)) / 60;
        const ss = secs % 60;
        const expected = h > 0 ? `${h}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${mm}:${String(ss).padStart(2, "0")}`;
        expect(m.duration?.totalText).toBe(expected);
      }),
    );
  });

  it("profile: only ticked fields, deterministic, no NaN, inputs untouched", () => {
    const recordArb = fc.record({ kind: fc.constantFrom("max-reps" as const, "max-load" as const), subject: label, value: fc.integer({ min: 1, max: 300 }) }).map((r) => rec("secret-id", r.kind, r.subject, r.value, r.kind === "max-reps" ? "reps" : "kg"));
    fc.assert(
      fc.property(
        fc.record({
          firstName: fc.option(fc.string(), { nil: undefined }),
          lastName: fc.option(fc.string(), { nil: undefined }),
          ageYears: fc.option(fc.integer({ min: 0, max: 120 }), { nil: undefined }),
          heightCm: fc.option(fc.integer({ min: 50, max: 250 }), { nil: undefined }),
          weightKg: fc.option(fc.integer({ min: 1, max: 500 }), { nil: undefined }),
          sports: fc.option(fc.array(fc.string(), { maxLength: 15 }), { nil: undefined }),
        }),
        fc.array(recordArb, { maxLength: 8 }),
        fc.subarray([...PROFILE_FIELDS]),
        styleArb,
        (p, bests, include, style) => {
          const before = JSON.stringify([p, bests]);
          const options = { include, ...style };
          const m = value(profileShareModel(p, bests, options));
          expect(profileShareModel(p, bests, options)).toEqual({ ok: true, value: m });
          expect(JSON.stringify([p, bests])).toBe(before);
          for (const f of PROFILE_FIELDS) if (!include.includes(f)) expect(m.visibleFields).not.toContain(f);
          expect(Object.keys(m).length - 1).toBe(m.visibleFields.length);
          expect(JSON.stringify(m)).not.toMatch(/"id":|secret-id/u);
          const text = value(profileShareText(m, profileLabels));
          expect(text).not.toMatch(/NaN|Infinity|undefined|null/u);
          expect(text.split("\n").length).toBeGreaterThanOrEqual(1);
        },
      ),
    );
  });
});

describe("sessionRecordSuggestions", () => {
  const other = session([set(0, "Pull-up", "set", "done", { reps: 5, loadKg: 15 })], { id: "later-session" });
  const items = [
    { session: session(SETS), day },
    { session: other, day: "2026-10-29" as IsoDate },
  ];

  it("proposes the best result per subject across sessions, with the session it came from, and never adds anything", () => {
    const found = value(sessionRecordSuggestions(items, existing));
    const pull = found.find((x) => x.record.subject === "Pull-up");
    expect(pull).toMatchObject({ previousBest: 10, improvement: 5, firstResult: false, record: { value: 15, day: "2026-10-29", activityId: "later-session" } });
    expect(found.find((x) => x.record.subject === "Push-up")).toBeUndefined();
    expect(found.find((x) => x.record.subject === "Plank")).toMatchObject({ record: { value: 60 } });
    expect(existing).toHaveLength(3);
  });

  it("does not propose again a value the person refused", () => {
    const refused = new Set(["pull-up|max-load|15"]);
    const found = value(sessionRecordSuggestions(items, existing, refused));
    expect(found.some((x) => x.record.subject === "Pull-up" && x.record.value === 15)).toBe(false);
  });
});
