import { putRecord, type LocalStore } from "@sinew/data";
import { err } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { LinkFlow, type LinkStateStore, type SavedLink } from "../src/link";
import type { SyncTransport } from "../src/transport";
import { device, InstantTiming, serverTransport, TestTime, type TestDevice } from "./support/direct";
import { SimServer } from "./support/server";
import { uuidOf } from "./support/world";

const key = (n: number) => ({ collection: "weights", id: uuidOf(n) });

/** What the app would keep in its own settings storage. */
function memorySaved(initial: SavedLink | null = null): LinkStateStore & { value: SavedLink | null } {
  const saved = {
    value: initial,
    load: () => Promise.resolve(saved.value),
    save: (state: SavedLink) => {
      saved.value = state;
      return Promise.resolve();
    },
  };
  return saved;
}

const flow = (d: TestDevice, transport: SyncTransport, saved = memorySaved()) =>
  LinkFlow.open({ local: d.local, transport, engine: d.engine, timing: new InstantTiming(), saved });

const values = async (store: LocalStore) => Object.fromEntries((await store.list("weights")).map((r) => [r.id.slice(-2), r.data]));

/** The cloud already holds keys 1 (newer than the phone's) and 2; the phone has 1 and 3 never synced. */
async function scenario() {
  const time = new TestTime();
  const server = new SimServer();
  const transport = serverTransport(server, time);
  const other = await device("tablet", time, transport);
  const phone = await device("phone", time, transport, { skewMs: -5_000 });
  await putRecord(phone.local.ctx, key(1), { kg: 1 });
  await putRecord(phone.local.ctx, key(3), { kg: 3 });
  await putRecord(other.local.ctx, key(1), { kg: 10 });
  await putRecord(other.local.ctx, key(2), { kg: 20 });
  await other.engine.sync();
  return { time, server, transport, phone, other };
}

describe("first access", () => {
  it("shows both sides before any choice and writes nothing", async () => {
    const { phone, transport } = await scenario();
    const link = await flow(phone, transport);
    expect(link.current()).toEqual({ phase: "unlinked" });
    const before = await phone.store.allRecords();
    const preview = await link.begin();
    expect(preview.ok && preview.value).toEqual({ local: { records: 2, pending: 2 }, cloud: { records: 2, invalid: 0 }, differing: 1 });
    expect(link.current().phase).toBe("linking");
    expect(await phone.store.allRecords()).toEqual(before);
    expect(await phone.store.listRestorePoints()).toEqual([]);
  });

  it("refuses to sync or choose before the cloud has been read", async () => {
    const { phone, transport } = await scenario();
    const link = await flow(phone, transport);
    expect(await link.sync()).toEqual(err({ code: "wrong-phase", phase: "unlinked" }));
    expect(await link.merge()).toEqual(err({ code: "wrong-phase", phase: "unlinked" }));
  });

  it("merge: last writer wins per record, nothing is lost, everything ends in the cloud", async () => {
    const { phone, other, transport, server } = await scenario();
    const saved = memorySaved();
    const link = await flow(phone, transport, saved);
    await link.begin();
    const applied = await link.merge();
    expect(applied.ok && applied.value.sync.ok).toBe(true);
    expect(await values(phone.store)).toEqual({ "01": { kg: 10 }, "02": { kg: 20 }, "03": { kg: 3 } });
    expect(server.snapshot().size).toBe(3);
    // The phone's older version of key 1 lost: it is in the server's history, not dropped.
    expect([...server.historyVersions().values()].some((h) => h.reason === "superseded" && h.data !== null)).toBe(true);
    await other.engine.sync();
    expect(await values(other.store)).toEqual({ "01": { kg: 10 }, "02": { kg: 20 }, "03": { kg: 3 } });
    expect(saved.value).toMatchObject({ phase: "synced", choice: "merge" });
    expect((await phone.store.listRestorePoints()).length).toBe(1);
  });

  it("use cloud: needs explicit confirmation, keeps a restore point, and can be undone", async () => {
    const { phone, transport } = await scenario();
    const link = await flow(phone, transport);
    await link.begin();
    expect(await link.useCloud({ confirm: false } as unknown as { confirm: true })).toEqual(err({ code: "not-confirmed" }));
    expect(await values(phone.store)).toEqual({ "01": { kg: 1 }, "03": { kg: 3 } });
    const applied = await link.useCloud({ confirm: true });
    expect(applied.ok).toBe(true);
    expect(await values(phone.store)).toEqual({ "01": { kg: 10 }, "02": { kg: 20 } });
    expect(await phone.store.outbox()).toEqual([]);
    expect(await link.undo()).toEqual({ ok: true, value: undefined });
    expect(await values(phone.store)).toEqual({ "01": { kg: 1 }, "03": { kg: 3 } });
    expect((await phone.store.outbox()).length).toBe(2);
    expect(link.current()).toEqual({ phase: "unlinked" });
  });

  it("use local: the device's data wins everywhere, cloud-only records are deleted", async () => {
    const { phone, other, transport } = await scenario();
    const link = await flow(phone, transport);
    await link.begin();
    expect(await link.useLocal({ confirm: false } as unknown as { confirm: true })).toEqual(err({ code: "not-confirmed" }));
    const applied = await link.useLocal({ confirm: true });
    expect(applied.ok && applied.value.sync.ok).toBe(true);
    await other.engine.sync();
    expect(await values(other.store)).toEqual({ "01": { kg: 1 }, "03": { kg: 3 } });
    expect(await values(phone.store)).toEqual({ "01": { kg: 1 }, "03": { kg: 3 } });
  });

  it("refuses «use cloud» when the cloud snapshot has rows this app cannot read; merge stays possible", async () => {
    const { phone, transport, server, time } = await scenario();
    server.rpc("push_records", { batch: [{ collection: "Weights", id: uuidOf(9), hlc: "001800000000000:000000:pc", deleted: false, data: { kg: 1 } }] }, time.now);
    const link = await flow(phone, transport);
    const preview = await link.begin();
    expect(preview.ok && preview.value.cloud.invalid).toBe(1);
    expect(await link.useCloud({ confirm: true })).toEqual(err({ code: "cloud-incomplete", invalid: 1 }));
    expect((await link.merge()).ok).toBe(true);
  });

  it("a network failure while reading the cloud changes nothing", async () => {
    const { phone } = await scenario();
    const down: SyncTransport = { push: () => Promise.resolve(err({ code: "network", message: "offline" })), pull: () => Promise.resolve(err({ code: "network", message: "offline" })) };
    const link = await flow(phone, down);
    expect(await link.begin()).toEqual(err({ code: "network", message: "offline" }));
    expect(link.current()).toEqual({ phase: "unlinked" });
    expect(await phone.store.listRestorePoints()).toEqual([]);
  });

  it("remembers the link across restarts; a failed first sync is retried by sync()", async () => {
    const { phone: before, transport, time } = await scenario();
    let up = false;
    const sometimes: SyncTransport = {
      push: (rows) => (up ? transport.push(rows) : Promise.resolve(err({ code: "network", message: "offline" }))),
      pull: (cursor, limit) => transport.pull(cursor, limit),
    };
    const phone = await device("phone", time, sometimes, { store: before.store, skewMs: -5_000 });
    const saved = memorySaved();
    const link = await flow(phone, sometimes, saved);
    await link.begin();
    const applied = await link.merge();
    expect(applied.ok && applied.value.sync.ok).toBe(false);
    expect(saved.value).toMatchObject({ phase: "linked", choice: "merge" });
    up = true;
    const reopened = await flow(phone, sometimes, saved);
    expect(reopened.current().phase).toBe("linked");
    expect((await reopened.sync()).ok).toBe(true);
    expect(saved.value).toMatchObject({ phase: "synced" });
  });
});
