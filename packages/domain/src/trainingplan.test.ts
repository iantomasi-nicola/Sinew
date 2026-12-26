import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, type IsoDate } from "./calendar";
import type { Result } from "./result";
import {
  changeWorkout,
  copyWorkout,
  createPlannedWorkout,
  loadByDay,
  markDeleted,
  markSent,
  mergeRemote,
  moveWorkout,
  pendingSend,
  queueForSend,
  removeWorkout,
  setLocked,
  swapDays,
  weekOf,
  type PlannedWorkout,
  type PlannedWorkoutInput,
  type RemoteWorkout,
  type SyncState,
} from "./trainingplan";

const MONDAY = "2026-10-26" as IsoDate;
const day = (n: number): IsoDate => addDays(MONDAY, n);

function value<T, E>(r: Result<T, E>): T {
  if (!r.ok) throw new Error(`unexpected error: ${String(r.error)}`);
  return r.value;
}

function errorOf<T, E>(r: Result<T, E>): E {
  if (r.ok) throw new Error("expected an error");
  return r.error;
}

function deepFreeze<T>(x: T): T {
  if (typeof x === "object" && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) deepFreeze(v);
  }
  return x;
}

function workout(over: Partial<PlannedWorkoutInput> & { id: string }): PlannedWorkout {
  return value(
    createPlannedWorkout({
      day: day(5),
      title: "Long run",
      sport: "run",
      script: "- 90m Z2",
      source: "local",
      sync: "local-only",
      ...over,
    }),
  );
}

const synced = (id: string, d: number, ext = `ext-${id}`): PlannedWorkout =>
  workout({ id, day: day(d), source: "intervals", sync: "in-sync", externalId: ext, startTime: "07:30", durationSeconds: 5400 });

const SYNCS: readonly SyncState[] = ["in-sync", "needs-send", "needs-delete-remote", "local-only"];

const workoutArb = (index: number): fc.Arbitrary<PlannedWorkout> =>
  fc
    .record({
      d: fc.integer({ min: 0, max: 13 }),
      sync: fc.constantFrom(...SYNCS),
      time: fc.option(fc.constantFrom("06:00", "12:30", "18:45"), { nil: undefined }),
      dur: fc.option(fc.integer({ min: 60, max: 20000 }), { nil: undefined }),
      remote: fc.boolean(),
    })
    .map(({ d, sync, time, dur, remote }) =>
      workout({
        id: `w${index}`,
        day: day(d),
        sync,
        source: remote ? "intervals" : "local",
        ...(remote && sync !== "local-only" ? { externalId: `ext-${index}` } : {}),
        ...(time !== undefined ? { startTime: time } : {}),
        ...(dur !== undefined ? { durationSeconds: dur } : {}),
      }),
    );

const planArb: fc.Arbitrary<readonly PlannedWorkout[]> = fc
  .integer({ min: 0, max: 8 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => workoutArb(i))))
  .map((items) => items as readonly PlannedWorkout[]);

describe("createPlannedWorkout", () => {
  it("accepts a valid workout and omits absent optional fields", () => {
    const w = workout({ id: "a" });
    expect(w).toEqual({ id: "a", day: day(5), title: "Long run", sport: "run", script: "- 90m Z2", source: "local", sync: "local-only" });
    expect("startTime" in w).toBe(false);
  });

  it.each(["25:99", "24:00", "7:30", "07:60", "", "ab:cd"])("rejects hostile time %j", (t) => {
    expect(errorOf(createPlannedWorkout({ id: "a", day: day(0), title: "t", sport: "run", script: "", source: "local", sync: "local-only", startTime: t }))).toBe("invalid-time");
  });

  it("rejects blank id/title, bad day and non-positive durations", () => {
    const base: PlannedWorkoutInput = { id: "a", day: day(0), title: "t", sport: "run", script: "", source: "local", sync: "local-only" };
    expect(errorOf(createPlannedWorkout({ ...base, id: "  " }))).toBe("invalid-id");
    expect(errorOf(createPlannedWorkout({ ...base, title: " " }))).toBe("invalid-title");
    expect(errorOf(createPlannedWorkout({ ...base, day: "2026-02-30" as IsoDate }))).toBe("invalid-day");
    expect(errorOf(createPlannedWorkout({ ...base, durationSeconds: 0 }))).toBe("invalid-duration");
    expect(errorOf(createPlannedWorkout({ ...base, durationSeconds: -5 }))).toBe("invalid-duration");
    expect(errorOf(createPlannedWorkout({ ...base, durationSeconds: Number.NaN }))).toBe("invalid-duration");
  });

  it("rejects an id (or externalId) already present in the plan", () => {
    const plan = [synced("a", 1)];
    const base: PlannedWorkoutInput = { id: "a", day: day(0), title: "t", sport: "run", script: "", source: "local", sync: "local-only" };
    expect(errorOf(createPlannedWorkout(base, plan))).toBe("duplicate-id");
    expect(errorOf(createPlannedWorkout({ ...base, id: "b", externalId: "ext-a", sync: "in-sync" }, plan))).toBe("duplicate-external-id");
    expect(createPlannedWorkout({ ...base, id: "b" }, plan).ok).toBe(true);
  });
});

describe("hand-written scenarios", () => {
  it("moving a long run from Saturday to Sunday makes it needs-send", () => {
    const plan = deepFreeze([synced("long", 5)]);
    const moved = value(moveWorkout(plan, "long", day(6)));
    expect(moved[0]?.day).toBe(day(6));
    expect(moved[0]?.sync).toBe("needs-send");
    expect(moved[0]?.externalId).toBe("ext-long");
    expect(plan[0]?.sync).toBe("in-sync");
  });

  it("a local-only workout stays local-only when moved, and a new time is applied", () => {
    const plan = [workout({ id: "x", startTime: "07:00" })];
    const moved = value(moveWorkout(plan, "x", day(6), "18:15"));
    expect(moved[0]?.sync).toBe("local-only");
    expect(moved[0]?.startTime).toBe("18:15");
  });

  it("refuses to move a locked workout and unknown ids", () => {
    const plan = [workout({ id: "x", locked: true })];
    expect(errorOf(moveWorkout(plan, "x", day(6)))).toBe("locked");
    expect(errorOf(moveWorkout(plan, "nope", day(6)))).toBe("unknown-workout");
    expect(errorOf(moveWorkout([workout({ id: "y" })], "y", day(6), "25:99"))).toBe("invalid-time");
  });

  it("copy is always local-only, unlocked and without externalId", () => {
    const original = { ...synced("long", 5), locked: true };
    const plan = deepFreeze([original]);
    const next = value(copyWorkout(plan, "long", day(12), "long-copy"));
    expect(next).toHaveLength(2);
    const copy = next[1];
    expect(copy?.sync).toBe("local-only");
    expect(copy?.source).toBe("local");
    expect(copy !== undefined && "externalId" in copy).toBe(false);
    expect(copy !== undefined && "locked" in copy).toBe(false);
    expect(copy?.day).toBe(day(12));
    expect(copy?.script).toBe("- 90m Z2");
    expect(errorOf(copyWorkout(next, "long", day(1), "long-copy"))).toBe("duplicate-id");
  });

  it("changing a workout follows the same sync rules and ignores no-op patches", () => {
    const plan = [synced("a", 1), workout({ id: "b" })];
    const changed = value(changeWorkout(plan, "a", { title: "Easy run", durationSeconds: 3600 }));
    expect(changed[0]).toMatchObject({ title: "Easy run", durationSeconds: 3600, sync: "needs-send" });
    expect(value(changeWorkout(plan, "b", { script: "- 30m Z1" }))[1]?.sync).toBe("local-only");
    expect(value(changeWorkout(plan, "a", { title: "Long run" }))).toBe(plan);
    expect(errorOf(changeWorkout(plan, "a", { title: " " }))).toBe("invalid-title");
    expect(errorOf(changeWorkout(plan, "a", { startTime: "25:99" }))).toBe("invalid-time");
    expect(errorOf(changeWorkout(plan, "a", { durationSeconds: 0 }))).toBe("invalid-duration");
  });

  it("a patch can clear the start time and the duration with null, and a null that clears nothing is no change (SNW-471)", () => {
    const plan = [workout({ id: "t", startTime: "07:30", durationSeconds: 1800 })];
    const cleared = value(changeWorkout(plan, "t", { startTime: null, durationSeconds: null }));
    expect(cleared[0]).not.toHaveProperty("startTime");
    expect(cleared[0]).not.toHaveProperty("durationSeconds");
    expect(value(changeWorkout(cleared, "t", { startTime: null, durationSeconds: null }))).toBe(cleared);
    expect(value(changeWorkout(plan, "t", { durationSeconds: null }))[0]).toMatchObject({ startTime: "07:30" });
  });

  it("swapping two days exchanges all the workouts and marks in-sync ones needs-send", () => {
    const plan = deepFreeze([synced("a", 1), synced("b", 1, "ext-b"), workout({ id: "c", day: day(3) }), synced("d", 5)]);
    const next = value(swapDays(plan, day(1), day(3)));
    expect(next.map((w) => [w.id, w.day])).toEqual([["a", day(3)], ["b", day(3)], ["c", day(1)], ["d", day(5)]]);
    expect(next.map((w) => w.sync)).toEqual(["needs-send", "needs-send", "local-only", "in-sync"]);
    expect(errorOf(swapDays(plan, day(1), day(1)))).toBe("same-day");
  });

  it("swapping refuses when any workout of the two days is locked", () => {
    const plan = [synced("a", 1), { ...workout({ id: "c", day: day(3) }), locked: true }];
    expect(errorOf(swapDays(plan, day(1), day(3)))).toBe("locked");
    expect(errorOf(removeWorkout(plan, "c"))).toBe("locked");
  });

  it("removing a workout with an externalId yields a PendingDeletion, never a silent remote delete", () => {
    const plan = deepFreeze([synced("a", 2), workout({ id: "b" })]);
    const { plan: next, pendingDeletion } = value(removeWorkout(plan, "a"));
    expect(next.map((w) => w.id)).toEqual(["b"]);
    expect(pendingDeletion).toEqual({ externalId: "ext-a", day: day(2) });
    const send = pendingSend(next, [pendingDeletion!]);
    expect(send.toDelete).toEqual([{ externalId: "ext-a", day: day(2) }]);
    expect(value(removeWorkout(plan, "b")).pendingDeletion).toBeNull();
    expect(markDeleted([pendingDeletion!], new Set(["ext-a"]))).toEqual([]);
    expect(markDeleted([pendingDeletion!], new Set())).toHaveLength(1);
  });

  it("weekOf orders by day and time (untimed last) and loadByDay flags unknown durations", () => {
    const plan = [
      workout({ id: "late", day: day(1), startTime: "18:00", durationSeconds: 1800 }),
      workout({ id: "none", day: day(1) }),
      workout({ id: "early", day: day(1), startTime: "06:00", durationSeconds: 3600 }),
      workout({ id: "out", day: day(8) }),
    ];
    expect(value(weekOf(plan, MONDAY)).map((w) => w.id)).toEqual(["early", "late", "none"]);
    expect(errorOf(weekOf(plan, day(1)))).toBe("not-monday");
    const load = value(loadByDay(plan, MONDAY));
    expect(load).toHaveLength(7);
    expect(load[1]).toEqual({ day: day(1), count: 3, knownSeconds: 5400, durationKnown: false });
    expect(load[0]).toEqual({ day: day(0), count: 0, knownSeconds: 0, durationKnown: true });
  });

  it("sends only needs-send workouts: create when no externalId, update otherwise", () => {
    const plan = [
      workout({ id: "new", sync: "needs-send" }),
      { ...synced("upd", 1), sync: "needs-send" as const },
      synced("ok", 2),
      workout({ id: "loc" }),
    ];
    const send = pendingSend(plan, []);
    expect(send.toCreate.map((w) => w.id)).toEqual(["new"]);
    expect(send.toUpdate.map((w) => w.id)).toEqual(["upd"]);
    expect(send.toDelete).toEqual([]);
  });

  it("queueForSend is the explicit step that makes a local-only workout sendable", () => {
    const plan = [workout({ id: "loc" })];
    expect(pendingSend(plan, []).toCreate).toEqual([]);
    expect(pendingSend(value(queueForSend(plan, "loc")), []).toCreate.map((w) => w.id)).toEqual(["loc"]);
  });

  it("markSent with partial results keeps the rest needs-send", () => {
    const plan = [workout({ id: "a", sync: "needs-send" }), workout({ id: "b", sync: "needs-send" })];
    const next = markSent(plan, new Map([["a", { externalId: "E1" }]]));
    expect(next[0]).toMatchObject({ sync: "in-sync", externalId: "E1" });
    expect(next[1]?.sync).toBe("needs-send");
  });
});

describe("mergeRemote", () => {
  const remote = (externalId: string, over: Partial<RemoteWorkout> = {}): RemoteWorkout => ({
    externalId,
    day: day(1),
    title: "Remote",
    sport: "run",
    script: "- 10m Z1",
    ...over,
  });

  it("adds a new remote as in-sync with a deterministic id", () => {
    const { plan, conflicts, missingRemote } = value(mergeRemote([], [remote("42", { startTime: "08:00" })]));
    expect(plan).toEqual([
      { id: "intervals:42", day: day(1), title: "Remote", sport: "run", script: "- 10m Z1", startTime: "08:00", source: "intervals", sync: "in-sync", externalId: "42" },
    ]);
    expect(conflicts).toEqual([]);
    expect(missingRemote).toEqual([]);
  });

  it("updates an in-sync local, keeps a local-only untouched, reports a needs-send conflict", () => {
    const sendLocal = { ...synced("n", 2), sync: "needs-send" as const, title: "Mine" };
    const plan = deepFreeze([synced("s", 1), sendLocal, workout({ id: "l" })]);
    const out = value(mergeRemote(plan, [remote("ext-s", { title: "Renamed" }), remote("ext-n", { title: "Theirs" })]));
    expect(out.plan[0]).toMatchObject({ id: "s", title: "Renamed", sync: "in-sync" });
    expect(out.plan[0] !== undefined && "startTime" in out.plan[0]).toBe(false);
    expect(out.plan[1]).toBe(sendLocal);
    expect(out.plan[2]).toBe(plan[2]);
    expect(out.conflicts).toHaveLength(1);
    expect(out.conflicts[0]).toMatchObject({ id: "n", local: { title: "Mine" }, remote: { title: "Theirs" } });
  });

  it("keeps a vanished remote locally and reports it, respecting the window", () => {
    const plan = [synced("gone", 1), synced("far", 40), workout({ id: "l" })];
    const all = value(mergeRemote(plan, []));
    expect(all.plan).toEqual(plan);
    expect(all.missingRemote).toEqual(["gone", "far"]);
    const windowed = value(mergeRemote(plan, [], { from: MONDAY, to: day(6) }));
    expect(windowed.missingRemote).toEqual(["gone"]);
  });

  it("rejects hostile remote input", () => {
    expect(errorOf(mergeRemote([], [remote("1", { startTime: "25:99" })]))).toBe("invalid-time");
    expect(errorOf(mergeRemote([], [remote("1"), remote("1")]))).toBe("duplicate-external-id");
    expect(errorOf(mergeRemote([], [remote(" ")]))).toBe("invalid-external-id");
    expect(errorOf(mergeRemote([workout({ id: "intervals:1" })], [remote("1")]))).toBe("duplicate-id");
  });
});

describe("properties", () => {
  it("operations never mutate their inputs and always return fresh results", () => {
    fc.assert(
      fc.property(planArb, fc.integer({ min: 0, max: 13 }), fc.integer({ min: 0, max: 13 }), (plan, a, b) => {
        const frozen = deepFreeze([...plan]);
        const id = frozen[0]?.id ?? "none";
        moveWorkout(frozen, id, day(a));
        copyWorkout(frozen, id, day(a), "fresh");
        changeWorkout(frozen, id, { title: "x" });
        swapDays(frozen, day(a), day(b));
        removeWorkout(frozen, id);
        weekOf(frozen, MONDAY);
        loadByDay(frozen, MONDAY);
        pendingSend(frozen, []);
        markSent(frozen, new Map([[id, { externalId: "E" }]]));
        mergeRemote(frozen, []);
        queueForSend(frozen, id);
        return true;
      }),
    );
  });

  it("moving away and back keeps every field except sync", () => {
    fc.assert(
      fc.property(planArb, fc.integer({ min: 0, max: 13 }), (plan, away) => {
        const original = plan.find((w) => w.locked !== true);
        fc.pre(original !== undefined && original.day !== day(away));
        if (original === undefined) return;
        const there = value(moveWorkout(plan, original.id, day(away)));
        const back = value(moveWorkout(there, original.id, original.day));
        const result = back.find((w) => w.id === original.id);
        expect({ ...result, sync: original.sync }).toEqual(original);
        expect(back.length).toBe(plan.length);
      }),
    );
  });

  it("pendingSend never includes local-only or in-sync workouts", () => {
    fc.assert(
      fc.property(planArb, (plan) => {
        const send = pendingSend(plan, []);
        for (const w of [...send.toCreate, ...send.toUpdate]) expect(w.sync).toBe("needs-send");
        for (const w of send.toCreate) expect(w.externalId).toBeUndefined();
        for (const w of send.toUpdate) expect(w.externalId).toBeDefined();
      }),
    );
  });

  it("markSent with partial results only confirms the given needs-send workouts", () => {
    fc.assert(
      fc.property(planArb, fc.func(fc.boolean()), (plan, pick) => {
        const results = new Map<string, { externalId: string }>();
        for (const w of plan) if (pick(w.id)) results.set(w.id, { externalId: `E-${w.id}` });
        const next = markSent(plan, results);
        expect(next).toHaveLength(plan.length);
        next.forEach((after, i) => {
          const before = plan[i];
          if (before === undefined) return;
          if (before.sync === "needs-send" && results.has(before.id)) {
            expect(after.sync).toBe("in-sync");
            expect(after.externalId).toBe(`E-${before.id}`);
          } else {
            expect(after).toBe(before);
          }
        });
      }),
    );
  });

  it("mergeRemote never loses a needs-send local nor any local id", () => {
    fc.assert(
      fc.property(planArb, fc.func(fc.boolean()), (plan, include) => {
        const remote: RemoteWorkout[] = plan.flatMap((w) =>
          w.externalId !== undefined && include(w.id)
            ? [{ externalId: w.externalId, day: day(0), title: "Other", sport: "run", script: "z" }]
            : [],
        );
        const out = value(mergeRemote(plan, remote));
        for (const before of plan) {
          const after = out.plan.find((w) => w.id === before.id);
          expect(after).toBeDefined();
          if (before.sync === "needs-send" || before.sync === "local-only" || before.sync === "needs-delete-remote") {
            expect(after).toBe(before);
          }
        }
        const conflictIds = new Set(out.conflicts.map((c) => c.id));
        for (const w of plan) {
          if (w.sync === "needs-send" && w.externalId !== undefined && remote.some((r) => r.externalId === w.externalId)) {
            expect(conflictIds.has(w.id)).toBe(true);
          }
        }
      }),
    );
  });
});

describe("setLocked", () => {
  it("locks and unlocks one workout without changing its sync state, and the lock refuses the other edits", () => {
    const plan = [workout({ id: "a", sync: "in-sync" }), workout({ id: "b" })];
    const locked = value(setLocked(plan, "a", true));
    expect(locked[0]).toMatchObject({ locked: true, sync: "in-sync" });
    expect(locked[1]).toBe(plan[1]);
    expect(errorOf(moveWorkout(locked, "a", day(3)))).toBe("locked");
    const open = value(setLocked(locked, "a", false));
    expect(open[0]?.locked).toBeUndefined();
    expect(value(moveWorkout(open, "a", day(3)))[0]?.day).toBe(day(3));
    expect(plan[0]?.locked).toBeUndefined();
  });

  it("is a no-op when the state already is the one asked, and refuses an unknown workout", () => {
    const plan = [workout({ id: "a" })];
    expect(value(setLocked(plan, "a", false))).toBe(plan);
    expect(errorOf(setLocked(plan, "zzz", true))).toBe("unknown-workout");
  });
});
