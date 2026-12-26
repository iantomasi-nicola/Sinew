import { describe, expect, it } from "vitest";
import { parseScript, type LiveEvent, type LiveState, type WorkoutSession } from "@sinew/domain";
import { apply, start, toSavedSession } from "@sinew/domain/live-workout";
import { ingestRemote } from "./ingest";
import { createMemoryStore } from "./memory-store";
import { makeContext, stamp, uuid } from "./test-support/fixtures";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { workoutSessionFromData, workoutSessionToData } from "./workout-session-records";

const T0 = 1_700_000_000_000;
const sec = (n: number): number => n * 1000;

function run(text: string, steps: readonly (readonly [number, LiveEvent])[]): WorkoutSession {
  const parsed = parseScript(text);
  if (!parsed.ok) throw new Error("bad script");
  const started = start(parsed.value, T0, { sessionId: uuid(1) });
  if (!started.ok) throw new Error("start");
  let state: LiveState = started.value;
  for (const [dt, event] of [[0, { type: "begin" }], ...steps] as readonly (readonly [number, LiveEvent])[]) {
    const next = apply(state, event, T0 + sec(dt));
    if (!next.ok) throw new Error(JSON.stringify(next.error));
    state = next.value;
  }
  const saved = toSavedSession(state);
  if (!saved.ok) throw new Error("save");
  return saved.value;
}

const strength = (): WorkoutSession => run("3x8 squat 60kg", [[30, { type: "completeSet", reps: 8, loadKg: 60 }], [60, { type: "finish" }]]);
const intervals = (): WorkoutSession => run("2x (3m 95% pace, 2m Z1)", [[100, { type: "pause" }], [160, { type: "resume" }], [200, { type: "finish" }]]);

describe("workout_sessions: round trip", () => {
  it.each([["strength", strength], ["intervals with a pause", intervals]])("%s survives write, JSON and read unchanged", (_name, make) => {
    const session = make();
    const back = workoutSessionFromData(JSON.parse(JSON.stringify(workoutSessionToData(session))));
    expect(back).toEqual({ ok: true, value: session });
  });
});

describe("workout_sessions: the sport", () => {
  it("is kept, and a session stored before the field existed reads back without one", () => {
    const withSport = { ...strength(), sport: "strength" };
    const stored = JSON.parse(JSON.stringify(workoutSessionToData(withSport)));
    expect(stored.sport).toBe("strength");
    expect(workoutSessionFromData(stored)).toEqual({ ok: true, value: withSport });
    delete stored.sport;
    const back = workoutSessionFromData(stored);
    expect(back.ok && back.value).not.toHaveProperty("sport");
  });
});

describe("workout_sessions: hostile data", () => {
  it.each([
    ["null", null],
    ["a number", 7],
    ["missing id", { ...workoutSessionToData(strength()) as object, id: undefined }],
    ["a zone outside 1-7", (() => { const d = JSON.parse(JSON.stringify(workoutSessionToData(intervals()))); d.sets[0].phase.target = { zone: 9 }; return d; })()],
    ["counts that do not match", (() => { const d = JSON.parse(JSON.stringify(workoutSessionToData(strength()))); d.counts.done += 1; return d; })()],
    ["a finish before the start", (() => { const d = JSON.parse(JSON.stringify(workoutSessionToData(strength()))); d.finishedAtMs = d.startedAtMs - 1; return d; })()],
  ])("refuses %s with a one-line message", (_name, data) => {
    const r = workoutSessionFromData(data);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("\n");
  });

  it("ignores fields written by a newer app version", () => {
    const data = { ...(JSON.parse(JSON.stringify(workoutSessionToData(strength()))) as object), futureField: 1 };
    expect(workoutSessionFromData(data).ok).toBe(true);
  });
});

describe("workout_sessions: the collection", () => {
  it("is registered, so a bad remote row goes to quarantine instead of the store", async () => {
    const store = createMemoryStore();
    const ctx = makeContext(store, { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    const good = { collection: "workout_sessions", id: uuid(1), hlc: stamp(1), deleted: false, data: workoutSessionToData(strength()) };
    const bad = { collection: "workout_sessions", id: uuid(2), hlc: stamp(2), deleted: false, data: { id: uuid(2) } };
    await ingestRemote(ctx, [good, bad], 8);
    expect((await store.list("workout_sessions")).map((r) => r.id)).toEqual([uuid(1)]);
    expect((await store.listQuarantine()).map((q) => q.payload)).toEqual([bad]);
  });
});
