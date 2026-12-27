import { describe, expect, it } from "vitest";
import { editSession, type Activity, type IsoDate, type SyncedSession } from "@sinew/domain";
import { activityFromData, activityToData } from "./activity-records";
import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./app-schemas";
import { commitRecords, putRecord } from "./context";
import type { Json } from "./json";
import { createMemoryStore } from "./memory-store";
import { validateRecord } from "./record";
import { expiredRemovals, mergeSessions, removalChange, removedSessionFromData, restoreSessions, sessionFromData, sessionToData } from "./session-records";
import { makeContext, NOW, stamp, uuid } from "./test-support/fixtures";

// Synthetic sessions only.
const DAY = 86_400_000;
const must = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const run = (n: number, over: Partial<Activity> = {}): Activity => ({ id: uuid(n), source: "intervals", sport: "running", day: "2026-10-27" as IsoDate, durationSeconds: 3000, distanceMeters: 10200, externalId: `i${n}`, ...over });
const stored = (s: SyncedSession) => ({ collection: "activities", id: s.activity.id, data: JSON.parse(JSON.stringify(sessionToData(s))) as Json, hlc: stamp(NOW), deleted: false });
const plain = (n: number): SyncedSession => ({ activity: run(n), edits: {} });
const edited = must(editSession(plain(1), { distanceMeters: 10000, name: "Mine" }));

describe("a session shared with intervals.icu, as a record", () => {
  it("a record written before this version reads as an untouched session and is written back the same", () => {
    const old = activityToData(run(1));
    const session = must(sessionFromData(old));
    expect(session).toEqual({ activity: run(1), edits: {} });
    expect(sessionToData(session)).toEqual(old);
  });

  it("survives the round trip with its edits, and every other screen still reads it as an activity", () => {
    const data = JSON.parse(JSON.stringify(sessionToData(edited))) as unknown;
    expect(data).toMatchObject({ name: "Mine", distanceMeters: 10000, edits: { name: { imported: null }, distanceMeters: { imported: 10200 } } });
    expect(must(sessionFromData(data))).toEqual(edited);
    expect(must(activityFromData(data)).distanceMeters).toBe(10000);
  });

  it("refuses edits that are not values a session can hold", () => {
    const bad = (edits: unknown) => validateRecord({ ...stored(plain(1)), data: { ...(activityToData(run(1)) as object), edits } }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok;
    expect(bad({ distanceMeters: { imported: 10 } })).toBe(true);
    expect(bad({ distanceMeters: { imported: -10 } })).toBe(false);
    expect(bad({ durationSeconds: { imported: null } })).toBe(false);
    expect(bad({ somethingElse: { imported: 1 } })).toBe(false);
    expect(bad("oops")).toBe(false);
  });
});

describe("mergeSessions", () => {
  it("writes only what changed, and nothing the second time, whatever the order", () => {
    const imports = [{ activity: run(1), name: "There" }, { activity: run(2) }, { activity: run(3, { distanceMeters: 5000 }) }];
    const first = mergeSessions([stored(edited), stored(plain(2)), stored(plain(3))], imports);
    expect(first.puts.map((p) => p.key.id).sort()).toEqual([uuid(1), uuid(3)]);
    expect(must(sessionFromData(first.puts.find((p) => p.key.id === uuid(1))?.data))).toMatchObject({ name: "Mine", edits: { name: { imported: null, incoming: "There" }, distanceMeters: { imported: 10200 } } });
    expect(mergeSessions(first.sessions.map(stored), [...imports].reverse()).puts).toEqual([]);
  });
});

describe("removing and bringing back", () => {
  async function removedAt(when: number) {
    const ctx = makeContext(createMemoryStore(), { schemas: ALL_DOMAIN_COLLECTION_SCHEMAS });
    for (const s of [plain(2), edited]) must(await putRecord(ctx, { collection: "activities", id: s.activity.id }, sessionToData(s)));
    must(await commitRecords(ctx, removalChange({ remove: [plain(2)], keep: [edited] }, when)));
    return ctx;
  }

  it("the removed one leaves the activities and waits whole; the person's own stays, under their name", async () => {
    const ctx = await removedAt(NOW);
    const [own, ...others] = await ctx.store.list("activities");
    expect(others).toEqual([]);
    expect(own?.data).toMatchObject({ id: uuid(1), source: "manual", gone: true, distanceMeters: 10000 });
    const [held] = await ctx.store.list("removed_activities");
    expect(must(removedSessionFromData(held?.data))).toEqual({ session: plain(2), removedAt: NOW });
  });

  it("comes back after 29 days as the person's own, once; not after 31", async () => {
    const ctx = await removedAt(NOW);
    ctx.setNow(NOW + 29 * DAY);
    expect(await restoreSessions(ctx, [uuid(2)])).toEqual({ ok: true, value: 1 });
    expect((await ctx.store.get({ collection: "activities", id: uuid(2) }))?.data).toMatchObject({ source: "manual", gone: true, distanceMeters: 10200, externalId: "i2" });
    expect(await ctx.store.list("removed_activities")).toEqual([]);
    expect(await restoreSessions(ctx, [uuid(2)])).toEqual({ ok: false, error: { code: "not-found" } });

    const late = await removedAt(NOW);
    late.setNow(NOW + 31 * DAY);
    expect(await restoreSessions(late, [uuid(2)])).toEqual({ ok: false, error: { code: "expired" } });
    expect((await late.store.get({ collection: "activities", id: uuid(2) }))?.deleted).toBe(true);
  });

  it("only the expired ones, or the ones whose session is back, are forgotten", async () => {
    const records = await (await removedAt(NOW)).store.list("removed_activities");
    expect(expiredRemovals(records, new Set(), NOW + 29 * DAY)).toEqual([]);
    expect(expiredRemovals(records, new Set(), NOW + 31 * DAY)).toEqual([{ collection: "removed_activities", id: uuid(2) }]);
    expect(expiredRemovals(records, new Set([uuid(2)]), NOW)).toEqual([{ collection: "removed_activities", id: uuid(2) }]);
  });
});
