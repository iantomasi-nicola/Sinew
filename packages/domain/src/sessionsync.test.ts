import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate } from "./calendar";
import {
  canRestore,
  conflictFields,
  createSyncedSession,
  editSession,
  fieldValue,
  isEdited,
  keepAsOwn,
  mergeSession,
  planRemovals,
  resolveConflicts,
  SESSION_FIELDS,
  type ConflictChoice,
  type FieldValue,
  type RemovalInput,
  type SessionField,
  type SyncedSession,
} from "./sessionsync";
import type { Activity } from "./activities";
import type { Result } from "./result";

// Synthetic sessions only.

const must = <T, E>(r: Result<T, E>): T => {
  if (!r.ok) throw new Error(String(r.error));
  return r.value;
};

const RUN: Activity = { id: "a1", source: "intervals", sport: "running", day: "2026-10-27" as IsoDate, startMinute: 420, durationSeconds: 3000, distanceMeters: 10200, avgHeartRate: 148, externalId: "i1" };
type Remote = { activity: Activity; name?: string };
const remote = (over: Partial<Activity> = {}, name: string | undefined = "Morning run"): Remote => ({ activity: { ...RUN, ...over }, ...(name === undefined ? {} : { name }) });
const imported = must(mergeSession(null, remote()));

describe("the same session here and on intervals.icu", () => {
  it("a session nobody touched carries no edits and follows intervals.icu", () => {
    expect(imported.edits).toEqual({});
    const next = must(mergeSession(imported, remote({ distanceMeters: 10300 }, "Tempo")));
    expect(next.activity.distanceMeters).toBe(10300);
    expect(next.name).toBe("Tempo");
    expect(isEdited(next)).toBe(false);
  });

  it("changed only here: the person's value stays, and the last imported one is remembered", () => {
    const mine = must(editSession(imported, { distanceMeters: 10000 }));
    expect(mine.edits).toEqual({ distanceMeters: { imported: 10200 } });
    expect(must(mergeSession(mine, remote()))).toEqual(mine);
  });

  it("changed on both sides in different fields: both changes live together, no conflict", () => {
    const mine = must(editSession(imported, { distanceMeters: 10000 }));
    const next = must(mergeSession(mine, remote({ durationSeconds: 3100 }, "Tempo")));
    expect(next.activity).toMatchObject({ distanceMeters: 10000, durationSeconds: 3100 });
    expect(next.name).toBe("Tempo");
    expect(conflictFields(next)).toEqual([]);
  });

  it("the same field changed on both sides after the import: a conflict, with the person's value still shown", () => {
    const mine = must(editSession(imported, { distanceMeters: 10000 }));
    const next = must(mergeSession(mine, remote({ distanceMeters: 10400 })));
    expect(next.activity.distanceMeters).toBe(10000);
    expect(next.edits).toEqual({ distanceMeters: { imported: 10200, incoming: 10400 } });
    expect(conflictFields(next)).toEqual(["distanceMeters"]);
    expect(must(mergeSession(next, remote({ distanceMeters: 10400 })))).toEqual(next);
    // intervals.icu goes back to what it was: there is nothing left to decide.
    expect(must(mergeSession(next, remote()))).toEqual(mine);
    // intervals.icu ends up where the person already is: agreed.
    expect(must(mergeSession(next, remote({ distanceMeters: 10000 }))).edits).toEqual({});
  });

  it("a value taken away is not zero, on either side", () => {
    const cleared = must(editSession(imported, { avgHeartRate: null }));
    expect(cleared.activity.avgHeartRate).toBeUndefined();
    expect(must(mergeSession(cleared, remote())).activity.avgHeartRate).toBeUndefined();
    const withoutDistance = JSON.parse(JSON.stringify({ ...RUN, distanceMeters: undefined })) as Activity;
    const mine = must(editSession(imported, { distanceMeters: 10000 }));
    expect(must(mergeSession(mine, { activity: withoutDistance, name: "Morning run" })).edits).toEqual({ distanceMeters: { imported: 10200, incoming: null } });
  });

  it("choosing: «mine» stays decided at the next read, «theirs» follows intervals.icu again, a field left out stays open", () => {
    const mine = must(editSession(imported, { distanceMeters: 10000, name: "Mine" }));
    const both = remote({ distanceMeters: 10400 }, "Theirs");
    const open = must(mergeSession(mine, both));
    expect(conflictFields(open)).toEqual(["name", "distanceMeters"]);
    const one = must(resolveConflicts(open, { distanceMeters: "mine" }));
    expect(conflictFields(one)).toEqual(["name"]);
    const done = must(resolveConflicts(one, { name: "theirs" }));
    expect(done.name).toBe("Theirs");
    expect(done.activity.distanceMeters).toBe(10000);
    expect(must(mergeSession(done, both))).toEqual(done);
    expect(must(mergeSession(done, remote({ distanceMeters: 10400 }, "Again"))).name).toBe("Again");
  });

  it("typing the imported value again forgets the change; typing over a conflict decides it", () => {
    const mine = must(editSession(imported, { distanceMeters: 10000 }));
    expect(must(editSession(mine, { distanceMeters: 10200 }))).toEqual(imported);
    const open = must(mergeSession(mine, remote({ distanceMeters: 10400 })));
    expect(must(editSession(open, { distanceMeters: 9900 })).edits).toEqual({ distanceMeters: { imported: 10400 } });
    expect(must(editSession(open, { distanceMeters: 10400 })).edits).toEqual({});
  });

  it("refuses an impossible value instead of storing it", () => {
    expect(editSession(imported, { durationSeconds: null }).ok).toBe(false);
    expect(editSession(imported, { avgHeartRate: 900 }).ok).toBe(false);
    expect(editSession(imported, { name: "  " }).ok).toBe(false);
    expect(createSyncedSession({ activity: RUN, edits: { avgHeartRate: { imported: 148, incoming: 900 } } })).toEqual({ ok: false, error: "invalid-edit" });
  });

  it("property: the merge equals a three-way merge written the other way round, is idempotent, and choosing closes everything", () => {
    const optional = <T>(values: readonly T[]) => fc.constantFrom<T | null>(null, ...values);
    const values = fc.record({
      name: optional(["A", "B", "C"]),
      sport: fc.constantFrom("running", "cycling", "strength"),
      day: fc.constantFrom("2026-10-27", "2026-10-28", "2026-10-29"),
      startMinute: optional([0, 420, 421]),
      durationSeconds: fc.constantFrom(1800, 3000, 3600),
      distanceMeters: optional([0, 10000, 10200]),
      elevationGainMeters: optional([0, 50, 90]),
      avgHeartRate: optional([120, 148, 160]),
      energyKcal: optional([0, 500, 600]),
    });
    type Values = Record<SessionField, FieldValue>;
    const asRemote = (v: Values): Remote => {
      const { name, ...rest } = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null)) as Record<string, unknown>;
      return { activity: { id: "a1", source: "intervals", externalId: "i1", ...rest } as unknown as Activity, ...(name === undefined ? {} : { name: name as string }) };
    };
    const read = (s: SyncedSession): Values => Object.fromEntries(SESSION_FIELDS.map((f) => [f, fieldValue(s, f)])) as Values;
    fc.assert(
      fc.property(values, values, values, fc.array(fc.constantFrom<ConflictChoice>("mine", "theirs"), { minLength: 9, maxLength: 9 }), (base, mine, theirs, picks) => {
        const session = must(editSession(must(mergeSession(null, asRemote(base))), mine));
        expect(read(session)).toEqual(mine);
        const merged = must(mergeSession(session, asRemote(theirs)));
        // Second way: from the three versions alone, without `edits`.
        const changedHere = (f: SessionField): boolean => mine[f] !== base[f];
        const changedThere = (f: SessionField): boolean => theirs[f] !== base[f];
        expect(read(merged)).toEqual(Object.fromEntries(SESSION_FIELDS.map((f) => [f, changedHere(f) ? mine[f] : theirs[f]])));
        expect(conflictFields(merged)).toEqual(SESSION_FIELDS.filter((f) => changedHere(f) && changedThere(f) && mine[f] !== theirs[f]));
        expect(must(mergeSession(merged, asRemote(theirs)))).toEqual(merged);
        const choices = Object.fromEntries(SESSION_FIELDS.map((f, i) => [f, picks[i]])) as Record<SessionField, ConflictChoice>;
        const open = conflictFields(merged);
        const chosen = must(resolveConflicts(merged, choices));
        expect(conflictFields(chosen)).toEqual([]);
        for (const f of open) expect(fieldValue(chosen, f)).toBe(choices[f] === "mine" ? mine[f] : theirs[f]);
        expect(must(mergeSession(chosen, asRemote(theirs)))).toEqual(chosen);
        // What was stored can always be read back.
        expect(must(createSyncedSession(JSON.parse(JSON.stringify(merged)) as SyncedSession))).toEqual(merged);
      }),
      { seed: 20261226, numRuns: 500 },
    );
  });
});

describe("a session that is no longer on intervals.icu", () => {
  const session = (n: number, over: Partial<Activity> = {}): SyncedSession => must(mergeSession(null, remote({ id: `a${n}`, externalId: `i${n}`, ...over })));
  const many = (count: number): SyncedSession[] => Array.from({ length: count }, (_, i) => session(i + 1));
  const ids = (sessions: readonly SyncedSession[]): string[] => sessions.map((s) => s.activity.id);
  const without = (sessions: readonly SyncedSession[], ...gone: string[]): Set<string> => new Set(sessions.map((s) => s.activity.externalId ?? "").filter((id) => !gone.includes(id)));
  const plan = (sessions: readonly SyncedSession[], over: Partial<RemovalInput>) =>
    planRemovals({ sessions, linkedIds: new Set(), remoteIds: without(sessions), window: { from: "2026-07-30" as IsoDate, to: "2026-10-28" as IsoDate }, complete: true, ...over });

  it("nothing missing: nothing to do; one missing from a whole answer: it goes", () => {
    const all = many(10);
    expect(plan(all, {})).toEqual({ kind: "none" });
    const p = plan(all, { remoteIds: without(all, "i3") });
    expect(p.kind === "apply" && [ids(p.remove), ids(p.keep)]).toEqual([["a3"], []]);
  });

  it("an answer that is not whole, or empty while there are sessions here, removes nothing", () => {
    const all = many(10);
    expect(plan(all, { remoteIds: without(all, "i3"), complete: false })).toEqual({ kind: "incomplete" });
    expect(plan(all, { remoteIds: new Set() })).toEqual({ kind: "empty-answer" });
    expect(plan([], { remoteIds: new Set() })).toEqual({ kind: "none" });
  });

  it("an edited or linked session is never removed: it becomes the person's", () => {
    const all = many(12).map((s, i) => (i === 0 ? must(editSession(s, { distanceMeters: 1 })) : s));
    const p = plan(all, { remoteIds: without(all, "i1", "i2"), linkedIds: new Set(["a2"]) });
    expect(p.kind === "apply" && [ids(p.remove), ids(p.keep)]).toEqual([[], ["a1", "a2"]]);
    const own = keepAsOwn(all[0] as SyncedSession);
    expect(own).toMatchObject({ gone: true, activity: { source: "manual", distanceMeters: 1 } });
    // Now the person's: never looked for again.
    expect(plan([own, ...all.slice(1)], { remoteIds: without(all, "i1") })).toEqual({ kind: "none" });
    // And if it comes back there, the two are one session again, with the person's change.
    const back = must(mergeSession(own, remote({ id: "a1", externalId: "i1" })));
    expect(back).toMatchObject({ activity: { source: "intervals", distanceMeters: 1 }, edits: { distanceMeters: { imported: 10200 } } });
    expect(back.gone).toBeUndefined();
  });

  it("outside the window nothing is missing, judged by the day intervals.icu knows", () => {
    const old = session(1, { day: "2026-07-29" as IsoDate });
    const others = many(12).slice(1);
    expect(plan([old, ...others], { remoteIds: without(others) })).toEqual({ kind: "none" });
    const movedIn = must(editSession(old, { day: "2026-10-01" }));
    expect(plan([movedIn, ...others], { remoteIds: without(others) })).toEqual({ kind: "none" });
  });

  it("sessions of other sources, or without their intervals.icu id, are never candidates", () => {
    const noRef = JSON.parse(JSON.stringify({ ...RUN, externalId: undefined })) as Activity;
    const others = many(10);
    const strays = [must(mergeSession(null, remote({ id: "m", source: "manual", externalId: "x" }))), must(mergeSession(null, { activity: { ...noRef, id: "n" } }))];
    expect(plan([...others, ...strays], { remoteIds: without(others) })).toEqual({ kind: "none" });
  });

  it("the limit: 10 of 50 go, 11 of 100 ask, more than a fifth asks, exactly a fifth goes", () => {
    const gone = (n: number): string[] => Array.from({ length: n }, (_, i) => `i${i + 1}`);
    const kind = (total: number, n: number) => plan(many(total), { remoteIds: without(many(total), ...gone(n)) }).kind;
    expect(kind(50, 10)).toBe("apply");
    expect(kind(100, 11)).toBe("confirm");
    expect(kind(5, 1)).toBe("apply");
    expect(kind(4, 1)).toBe("confirm");
    // The protected ones count for how strange the answer looks.
    const all = many(20);
    const p = plan(all, { remoteIds: without(all, ...gone(5)), linkedIds: new Set(["a1", "a2", "a3", "a4", "a5"]) });
    expect(p.kind).toBe("confirm");
  });

  it("the order of the sessions and of the answer does not matter (property)", () => {
    const all = many(30);
    fc.assert(
      fc.property(fc.shuffledSubarray(all, { minLength: 30 }), fc.shuffledSubarray([...without(all, "i4", "i9")], { minLength: 28 }), (sessions, order) => {
        const p = plan(sessions, { remoteIds: new Set(order) });
        expect(p.kind === "apply" && ids(p.remove).sort()).toEqual(["a4", "a9"]);
      }),
      { seed: 20261226, numRuns: 50 },
    );
  });

  it("can be brought back for 30 days", () => {
    const day = 86_400_000;
    expect(canRestore(0, 29 * day)).toBe(true);
    expect(canRestore(0, 30 * day)).toBe(true);
    expect(canRestore(0, 31 * day)).toBe(false);
  });
});
