import { putRecord } from "@sinew/data";
import { describe, expect, it, vi } from "vitest";
import type { SyncSnapshot } from "../data/types";
import { FakeCloud } from "../test-support/fake-cloud";
import { createTestRuntime, memoryKeyValue, TEST_ACCOUNT } from "../test-support/runtime";
import { LINK_STORAGE_KEY } from "./service";

const NOTE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOTE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const NOTE_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const stamp = (wall: number, node: string): string => `${String(wall).padStart(15, "0")}:000000:${node}`;

/** A record another device already put in the cloud, stamped far enough in the past to be an ordinary older version. */
const cloudNote = (id: string, text: string, wall = 1_000_000) => ({ collection: "sandbox", id, hlc: stamp(wall, "other"), deleted: false, data: { text } });

async function settled(read: () => SyncSnapshot, predicate: (s: SyncSnapshot) => boolean): Promise<SyncSnapshot> {
  await vi.waitFor(() => expect(predicate(read())).toBe(true));
  return read();
}

describe("without configuration", () => {
  it("is local-only, says so, and refuses to sign in without an error screen", async () => {
    const { runtime } = await createTestRuntime({ configured: false });
    expect(runtime.sync.getSnapshot()).toMatchObject({ configured: false, auth: "signed-out", link: null });
    const result = await runtime.sync.signIn(TEST_ACCOUNT.email, TEST_ACCOUNT.password);
    expect(result).toEqual({ ok: false, error: { code: "unconfigured", message: expect.any(String) } });
  });
});

describe("account", () => {
  it("starts signed out and tells a wrong password from a right one", async () => {
    const { runtime } = await createTestRuntime();
    await settled(runtime.sync.getSnapshot, (s) => s.auth === "signed-out");
    const wrong = await runtime.sync.signIn(TEST_ACCOUNT.email, "nope");
    expect(wrong).toMatchObject({ ok: false, error: { code: "invalid-credentials" } });
    expect(runtime.sync.getSnapshot()).toMatchObject({ auth: "signed-out", busy: false });
    const right = await runtime.sync.signIn(TEST_ACCOUNT.email, TEST_ACCOUNT.password);
    expect(right.ok).toBe(true);
    expect(runtime.sync.getSnapshot()).toMatchObject({ auth: "signed-in", email: TEST_ACCOUNT.email, link: "unlinked" });
  });

  it("resumes a session saved on the device, without asking again", async () => {
    const { runtime } = await createTestRuntime({ signedIn: true });
    const snapshot = await settled(runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    expect(snapshot.email).toBe(TEST_ACCOUNT.email);
  });

  it("gives the photo storage only once the person has chosen how to link this device: nothing before, signed out or local-only", async () => {
    const storage = { from: () => { throw new Error("not used"); } };
    const local = await createTestRuntime({ configured: false, storage });
    expect(local.runtime.sync.storageSession()).toBeNull();
    const out = await createTestRuntime({ storage });
    await settled(out.runtime.sync.getSnapshot, (s) => s.auth === "signed-out");
    expect(out.runtime.sync.storageSession()).toBeNull();
    await out.runtime.sync.signIn(TEST_ACCOUNT.email, TEST_ACCOUNT.password);
    // Signed in is not enough: the account page promises that nothing is sent before the choice.
    expect(out.runtime.sync.storageSession()).toBeNull();
    await out.runtime.sync.beginLink();
    expect(out.runtime.sync.storageSession()).toBeNull();
    await out.runtime.sync.applyLink("merge", false);
    const session = out.runtime.sync.storageSession();
    expect(session).toMatchObject({ userId: TEST_ACCOUNT.userId, storage });
    await session?.photoStatus();
    expect(out.cloud.calls.at(-1)).toEqual({ fn: "photo_storage_status", args: {} });
    await out.runtime.sync.signOut();
    expect(out.runtime.sync.storageSession()).toBeNull();
    const noStorage = await createTestRuntime({ signedIn: true });
    await settled(noStorage.runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    expect(noStorage.runtime.sync.storageSession()).toBeNull();
  });

  it("gives the Edge Functions of the signed-in account, and nothing when signed out or local-only", async () => {
    const functions = { invoke: async () => ({ data: null, error: null }) };
    const local = await createTestRuntime({ configured: false, functions });
    expect(local.runtime.sync.functionsClient()).toBeNull();
    const out = await createTestRuntime({ functions });
    await settled(out.runtime.sync.getSnapshot, (s) => s.auth === "signed-out");
    expect(out.runtime.sync.functionsClient()).toBeNull();
    await out.runtime.sync.signIn(TEST_ACCOUNT.email, TEST_ACCOUNT.password);
    expect(out.runtime.sync.functionsClient()).toBe(functions);
    await out.runtime.sync.signOut();
    expect(out.runtime.sync.functionsClient()).toBeNull();
  });

  it("signing out keeps every local record and forgets the session", async () => {
    const { runtime } = await createTestRuntime({ signedIn: true });
    await settled(runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    await putRecord(runtime.data.ctx, { collection: "sandbox", id: NOTE_A }, { text: "keep me" });
    await runtime.sync.signOut();
    expect(runtime.sync.getSnapshot()).toMatchObject({ auth: "signed-out", email: null, link: null });
    expect(await runtime.data.store.list("sandbox")).toHaveLength(1);
  });

  it("a session that ends by itself leaves the device signed out", async () => {
    const { runtime, gateway } = await createTestRuntime({ signedIn: true });
    await settled(runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    gateway?.expire();
    expect(runtime.sync.getSnapshot().auth).toBe("signed-out");
  });
});

describe("first link", () => {
  async function linkingRuntime() {
    const cloud = new FakeCloud();
    cloud.seed([cloudNote(NOTE_B, "from the cloud"), cloudNote(NOTE_C, "old cloud version")]);
    const test = await createTestRuntime({ cloud, signedIn: true });
    await settled(test.runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: NOTE_A }, { text: "only here" });
    await putRecord(test.runtime.data.ctx, { collection: "sandbox", id: NOTE_C }, { text: "newer local version" });
    return test;
  }

  it("nothing is sent before the user chooses", async () => {
    const { runtime, cloud } = await linkingRuntime();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(runtime.sync.getSnapshot().link).toBe("unlinked");
    expect(cloud.calls.filter((c) => c.fn === "push_records")).toHaveLength(0);
  });

  it("shows how many records each side has before anything changes", async () => {
    const { runtime, cloud } = await linkingRuntime();
    const preview = await runtime.sync.beginLink();
    expect(preview).toEqual({ ok: true, value: { local: { records: 2, pending: 2 }, cloud: { records: 2, invalid: 0 }, differing: 1 } });
    expect(runtime.sync.getSnapshot()).toMatchObject({ link: "linking", preview: { local: { records: 2 } } });
    expect(cloud.calls.filter((c) => c.fn === "push_records")).toHaveLength(0);
  });

  it("merge keeps both sides, the newest version of each record wins, and the device ends up synced", async () => {
    const { runtime, cloud } = await linkingRuntime();
    await runtime.sync.beginLink();
    const applied = await runtime.sync.applyLink("merge", false);
    expect(applied).toMatchObject({ ok: true, value: { choice: "merge", syncFailure: null } });
    const snapshot = await settled(runtime.sync.getSnapshot, (s) => s.link === "synced");
    expect(snapshot.engine).toMatchObject({ state: "idle", pending: 0 });
    const texts = Object.fromEntries(cloud.all().map((r) => [r.id, (r.data as { text: string }).text]));
    expect(texts).toEqual({ [NOTE_A]: "only here", [NOTE_B]: "from the cloud", [NOTE_C]: "newer local version" });
    expect(await runtime.data.store.list("sandbox")).toHaveLength(3);
  });

  it("the two choices that replace data do nothing without an explicit confirmation", async () => {
    const { runtime, cloud } = await linkingRuntime();
    await runtime.sync.beginLink();
    for (const choice of ["use-cloud", "use-local"] as const) {
      expect(await runtime.sync.applyLink(choice, false)).toEqual({ ok: false, error: { code: "not-confirmed" } });
    }
    expect(runtime.sync.getSnapshot().link).toBe("linking");
    expect(await runtime.data.store.list("sandbox")).toHaveLength(2);
    expect(cloud.all()).toHaveLength(2);
  });

  it("use cloud replaces the local data and the previous state can be restored", async () => {
    const { runtime } = await linkingRuntime();
    await runtime.sync.beginLink();
    const applied = await runtime.sync.applyLink("use-cloud", true);
    expect(applied.ok).toBe(true);
    const ids = (await runtime.data.store.list("sandbox")).map((r) => r.id).sort();
    expect(ids).toEqual([NOTE_B, NOTE_C]);
    expect(runtime.sync.getSnapshot().applied).toMatchObject({ choice: "use-cloud" });
    const undone = await runtime.sync.undoLink();
    expect(undone.ok).toBe(true);
    expect(runtime.sync.getSnapshot()).toMatchObject({ link: "unlinked", applied: null });
    expect((await runtime.data.store.list("sandbox")).map((r) => r.id).sort()).toEqual([NOTE_A, NOTE_C]);
  });

  it("use local makes the local data the truth, deleting what only the cloud had", async () => {
    const { runtime, cloud } = await linkingRuntime();
    await runtime.sync.beginLink();
    expect((await runtime.sync.applyLink("use-local", true)).ok).toBe(true);
    await settled(runtime.sync.getSnapshot, (s) => s.link === "synced");
    const live = cloud.all().filter((r) => !r.deleted).map((r) => r.id).sort();
    expect(live).toEqual([NOTE_A, NOTE_C]);
  });

  it("a failed first sync keeps the choice and is retried by the next sync", async () => {
    const { runtime, cloud } = await linkingRuntime();
    await runtime.sync.beginLink();
    cloud.failWith = { status: 0, code: "", message: "Failed to fetch" };
    const applied = await runtime.sync.applyLink("merge", false);
    expect(applied).toMatchObject({ ok: true, value: { syncFailure: { code: "network" } } });
    expect(runtime.sync.getSnapshot()).toMatchObject({ link: "linked", engine: { state: "offline" } });
    cloud.failWith = null;
    await runtime.sync.syncNow();
    expect(runtime.sync.getSnapshot()).toMatchObject({ link: "synced", engine: { state: "idle", pending: 0 } });
  });

  it("the choice survives a restart, but only for the same account", async () => {
    const first = await linkingRuntime();
    await first.runtime.sync.beginLink();
    await first.runtime.sync.applyLink("merge", false);
    await settled(first.runtime.sync.getSnapshot, (s) => s.link === "synced");
    expect(first.kv.get(LINK_STORAGE_KEY)).not.toBeNull();
    const restarted = await createTestRuntime({ cloud: first.cloud, signedIn: true, store: first.store, kv: first.kv });
    const snapshot = await settled(restarted.runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    expect(snapshot.link).toMatch(/linked|synced/);

    const other = memoryKeyValue();
    other.set(LINK_STORAGE_KEY, JSON.stringify({ userId: "someone-else", link: { phase: "synced", choice: "merge", restorePointId: "x" } }));
    const stranger = await createTestRuntime({ cloud: first.cloud, signedIn: true, store: first.store, kv: other });
    expect((await settled(stranger.runtime.sync.getSnapshot, (s) => s.auth === "signed-in")).link).toBe("unlinked");
  });
});

describe("sync after linking", () => {
  it("a local write is sent shortly after, and the pending count returns to zero", async () => {
    const { runtime, cloud } = await createTestRuntime({ signedIn: true });
    await settled(runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    await runtime.sync.beginLink();
    await runtime.sync.applyLink("merge", false);
    await settled(runtime.sync.getSnapshot, (s) => s.link === "synced");
    await putRecord(runtime.data.ctx, { collection: "sandbox", id: NOTE_A }, { text: "typed later" });
    await settled(runtime.sync.getSnapshot, (s) => s.engine?.state === "idle" && s.engine.pending === 0 && cloud.all().length === 1);
    expect(cloud.all()[0]).toMatchObject({ id: NOTE_A, data: { text: "typed later" } });
  });

  it("being offline is reported as offline, with the writes kept for later", async () => {
    const { runtime, cloud } = await createTestRuntime({ signedIn: true });
    await settled(runtime.sync.getSnapshot, (s) => s.auth === "signed-in");
    await runtime.sync.beginLink();
    await runtime.sync.applyLink("merge", false);
    await settled(runtime.sync.getSnapshot, (s) => s.link === "synced");
    cloud.failWith = { status: 0, code: "", message: "Failed to fetch" };
    await putRecord(runtime.data.ctx, { collection: "sandbox", id: NOTE_A }, { text: "written offline" });
    const snapshot = await settled(runtime.sync.getSnapshot, (s) => s.engine?.state === "offline");
    expect(snapshot.engine).toMatchObject({ state: "offline", pending: 1 });
    // The time of the last good sync is not forgotten while offline.
    expect(snapshot.lastSyncedAt).not.toBeNull();
    cloud.failWith = null;
    await runtime.sync.syncNow();
    expect(runtime.sync.getSnapshot().engine).toMatchObject({ state: "idle", pending: 0 });
    expect(cloud.all()).toHaveLength(1);
  });
});
