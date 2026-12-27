import { editSession, type IsoDate } from "@sinew/domain";
import { gearUseToData, putRecord, restoreSessions, sessionEffortToData, sessionFromData, sessionToData, type Json } from "@sinew/data";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { createFetchIcuClient, type IcuRead } from "./client";
import { ACTIVITIES } from "./collections";
import { getRemovals, resetRemovals } from "./removals";
import { confirmRemovals } from "./session-actions";
import { resetIcuStatus, updateIcuState } from "./state";
import { runIcuSync, type IcuSyncOutcome } from "./sync";
import { connect, NOW } from "./test-support";

/*
  Q2 (b) and Q3 (b) through the whole read, with a FAKE intervals.icu: synthetic sessions, no network, no real key.
*/

const DAY = 86_400_000;
const REMOVED = "removed_activities";
type Item = { id: string | null; start_date_local: string; type: string; name?: string; moving_time: number; distance?: number };
const item = (n: number, over: Partial<Item> = {}): Item => ({ id: `i${n}`, start_date_local: `2026-10-${String((n % 25) + 1).padStart(2, "0")}T07:00:00`, type: "Run", name: `Run ${n}`, moving_time: 3000, distance: 10200, ...over });
const many = (count: number): Item[] => Array.from({ length: count }, (_, i) => item(i + 1));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  resetIcuStatus();
  resetRemovals();
});

afterEach(() => {
  vi.useRealTimers();
});

/** `there` is what intervals.icu holds: the list answers from it and `/activity/{id}` too (404 when it is not there). `list` overrides the list alone. */
async function setup(there: Item[]) {
  const test = await createTestRuntime();
  await connect(test);
  const world = { there, list: null as null | (() => unknown | Response | Error), one: null as null | (() => Response | Error), now: NOW, asked: [] as string[] };
  const fake = (async (input: RequestInfo | URL): Promise<Response> => {
    const parts = new URL(String(input)).pathname.split("/");
    const single = parts.at(-2) === "activity" ? (parts.at(-1) ?? "") : null;
    if (single !== null) {
      world.asked.push(single);
      const answer = world.one?.();
      if (answer instanceof Error) throw answer;
      if (answer !== undefined) return answer;
      const found = world.there.find((x) => x.id === single);
      return found === undefined ? new Response("{}", { status: 404 }) : new Response(JSON.stringify(found));
    }
    const endpoint = parts.at(-1) as keyof IcuRead;
    if (endpoint !== "activities") return new Response("[]");
    const answer = world.list === null ? world.there : world.list();
    if (answer instanceof Error) throw answer;
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer));
  }) as typeof fetch;
  const sync = (): Promise<IcuSyncOutcome> => runIcuSync({ runtime: test.runtime, client: createFetchIcuClient({ fetch: fake }), now: () => world.now, online: () => true });
  const { ctx } = test.runtime.data;
  const rows = async (collection = ACTIVITIES) => test.store.list(collection);
  const find = async (externalId: string) => (await rows()).find((r) => (r.data as { externalId?: string }).externalId === externalId);
  const edit = async (externalId: string, values: Parameters<typeof editSession>[1]): Promise<string> => {
    const row = await find(externalId);
    const session = sessionFromData(row?.data);
    if (row === undefined || !session.ok) throw new Error("no such session");
    const next = editSession(session.value, values);
    if (!next.ok) throw new Error(next.error);
    await putRecord(ctx, { collection: ACTIVITIES, id: row.id }, sessionToData(next.value));
    return row.id;
  };
  await sync();
  return { test, world, sync, rows, find, edit, ctx };
}

const written = (o: IcuSyncOutcome): number | string => (o.kind === "done" ? o.summary.written.activities : o.kind);
const removedOf = (o: IcuSyncOutcome): number | string => (o.kind === "done" ? o.removed.length : o.kind);

describe("the same session changed here and on intervals.icu", () => {
  it("only here: it stays, and reading again writes nothing", async () => {
    const { sync, find, edit } = await setup(many(3));
    await edit("i1", { distanceMeters: 10000 });
    expect(written(await sync())).toBe(0);
    expect((await find("i1"))?.data).toMatchObject({ distanceMeters: 10000, edits: { distanceMeters: { imported: 10200 } } });
  });

  it("only there: it follows; on both, in different fields: both changes stay", async () => {
    const { world, sync, find, edit } = await setup(many(3));
    await edit("i1", { distanceMeters: 10000 });
    world.there = [item(1, { moving_time: 3100, name: "Tempo" }), item(2, { distance: 5000 }), item(3)];
    expect(written(await sync())).toBe(2);
    expect((await find("i1"))?.data).toMatchObject({ distanceMeters: 10000, durationSeconds: 3100, name: "Tempo" });
    expect((await find("i2"))?.data).toMatchObject({ distanceMeters: 5000 });
    expect(written(await sync())).toBe(0);
  });

  it("the same field on both sides: a conflict that waits, the person's value still in place, whatever the order of the answer", async () => {
    const { world, sync, find, edit } = await setup(many(3));
    await edit("i1", { distanceMeters: 10000 });
    world.there = [item(3), item(1, { distance: 10400 }), item(2)];
    await sync();
    expect((await find("i1"))?.data).toMatchObject({ distanceMeters: 10000, edits: { distanceMeters: { imported: 10200, incoming: 10400 } } });
    world.there = [...world.there].reverse();
    expect(written(await sync())).toBe(0);
  });
});

describe("a session deleted on intervals.icu", () => {
  it("goes from here too, once confirmed one by one, and can be brought back for 30 days", async () => {
    const { world, sync, find, rows, ctx } = await setup(many(10));
    world.there = many(10).slice(1);
    const outcome = await sync();
    expect(world.asked).toEqual(["i1"]);
    expect(removedOf(outcome)).toBe(1);
    expect(await find("i1")).toBeUndefined();
    expect(await rows(REMOVED)).toHaveLength(1);
    expect(removedOf(await sync())).toBe(0);

    expect((await restoreSessions(ctx, outcome.kind === "done" ? outcome.removed : [])).ok).toBe(true);
    expect((await find("i1"))?.data).toMatchObject({ source: "manual", gone: true });
    // Brought back means kept: the next read does not take it away again.
    expect(removedOf(await sync())).toBe(0);
    expect(await rows()).toHaveLength(10);
  });

  it("after 31 days what was removed is forgotten, after 29 it is still there", async () => {
    const { world, sync, rows } = await setup(many(10));
    world.there = many(10).slice(1);
    await sync();
    world.now = NOW + 29 * DAY;
    await sync();
    expect(await rows(REMOVED)).toHaveLength(1);
    world.now = NOW + 31 * DAY;
    await sync();
    expect(await rows(REMOVED)).toHaveLength(0);
  });

  it("comes back by itself if it is on intervals.icu again", async () => {
    const { world, sync, find, rows } = await setup(many(10));
    world.there = many(10).slice(1);
    await sync();
    world.there = many(10);
    await sync();
    expect((await find("i1"))?.data).toMatchObject({ source: "intervals" });
    expect(await rows(REMOVED)).toHaveLength(0);
  });

  it.each<[string, (w: { list: null | (() => unknown); one: null | (() => Response | Error) }) => void, string]>([
    ["an empty answer", (w) => { w.list = () => []; }, "empty-answer"],
    ["an unreadable item in the answer", (w) => { w.list = () => [...many(10).slice(1), item(99, { id: null })]; }, "incomplete"],
    ["an answer that is not a list", (w) => { w.list = () => ({ message: "oops" }); }, "incomplete"],
    ["a list cut short: the session still answers on its own", (w) => { w.list = () => many(10).slice(1); }, "incomplete"],
    ["the check refused with 429", (w) => { w.list = () => many(10).slice(1); w.one = () => new Response("", { status: 429 }); }, "incomplete"],
    ["the check without network", (w) => { w.list = () => many(10).slice(1); w.one = () => new TypeError("offline"); }, "incomplete"],
  ])("%s: nothing is removed, and it is said", async (_name, change, notice) => {
    const { world, sync, rows } = await setup(many(10));
    change(world);
    expect(removedOf(await sync())).toBe(0);
    expect(await rows()).toHaveLength(10);
    expect(getRemovals().kind).toBe(notice);
    world.list = null;
    world.one = null;
    await sync();
    expect(getRemovals().kind).toBe("none");
  });

  it.each([["401", () => new Response("", { status: 401 })], ["429", () => new Response("", { status: 429 })], ["no network", () => new TypeError("offline")]])("a read that fails (%s) changes nothing at all", async (_name, answer) => {
    const { test, world, sync } = await setup(many(10));
    const before = JSON.stringify(await test.store.allRecords());
    world.list = answer;
    expect((await sync()).kind).toBe("failed");
    expect(JSON.stringify(await test.store.allRecords())).toBe(before);
  });

  it("one the person changed, or gave gear or an effort to, stays as theirs", async () => {
    const { world, sync, find, edit, rows, ctx } = await setup(many(20));
    const changed = await edit("i1", { distanceMeters: 10000 });
    const geared = (await find("i2"))?.id ?? "";
    const rated = (await find("i3"))?.id ?? "";
    const use = "00000000-0000-4000-8000-0000000000aa";
    await putRecord(ctx, { collection: "gear_uses", id: use }, gearUseToData({ id: use, activityId: geared, gearId: "00000000-0000-4000-8000-0000000000ab" }));
    await putRecord(ctx, { collection: "session_efforts", id: rated }, sessionEffortToData({ id: rated, rpe: 7 }));
    world.there = many(20).slice(4);
    expect(removedOf(await sync())).toBe(1);
    const own = (await rows()).filter((r) => (r.data as { gone?: boolean }).gone === true);
    expect(own.map((r) => r.id).sort()).toEqual([changed, geared, rated].sort());
    expect(own.every((r) => (r.data as { source: string }).source === "manual")).toBe(true);
    expect(await find("i4")).toBeUndefined();
    expect(removedOf(await sync())).toBe(0);
  });

  it("never outside the days that were read, even if they were read once", async () => {
    updateIcuState({ pastDays: 365 });
    const old = item(50, { start_date_local: "2026-03-01T07:00:00" });
    const { world, sync, rows } = await setup([...many(10), old]);
    expect(await rows()).toHaveLength(11);
    updateIcuState({ pastDays: 90 });
    world.there = many(10);
    expect(removedOf(await sync())).toBe(0);
    expect(world.asked).toEqual([]);
    expect(await rows()).toHaveLength(11);
  });

  it("too many at once: nothing goes until the person says so; «remove» can be undone, «keep» makes them theirs", async () => {
    const { world, sync, rows, edit, ctx } = await setup(many(25));
    await edit("i1", { distanceMeters: 10000 });
    world.there = many(25).slice(11);
    expect(removedOf(await sync())).toBe(0);
    expect(await rows()).toHaveLength(25);
    const { kind, ids } = getRemovals();
    expect([kind, ids.length]).toEqual(["confirm", 11]);

    const done = await confirmRemovals(ctx, ids, "remove");
    expect(done.ok && done.value.removed).toHaveLength(10);
    expect(getRemovals().kind).toBe("none");
    expect(await rows()).toHaveLength(15);
    if (done.ok) await restoreSessions(ctx, done.value.removed);
    expect(await rows()).toHaveLength(25);
    expect((await sync()).kind).toBe("done");
    expect(getRemovals().kind).toBe("none");
  });

  it("keeping them all: they stay, as the person's, and are not asked about again", async () => {
    const { world, sync, rows, ctx } = await setup(many(25));
    world.there = many(25).slice(12);
    await sync();
    expect((await confirmRemovals(ctx, getRemovals().ids, "keep")).ok).toBe(true);
    expect(await rows()).toHaveLength(25);
    await sync();
    expect(getRemovals().kind).toBe("none");
  });

  it("a session recorded by hand, or a record written before this version, is never a candidate for the wrong reason", async () => {
    const { sync, rows, ctx } = await setup(many(10));
    const id = "00000000-0000-4000-8000-0000000000ac";
    const mine: Json = { id, source: "manual", sport: "running", day: "2026-10-20" as IsoDate, durationSeconds: 60 };
    await putRecord(ctx, { collection: ACTIVITIES, id }, mine);
    expect(removedOf(await sync())).toBe(0);
    expect(await rows()).toHaveLength(11);
  });
});
