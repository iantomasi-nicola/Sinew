import { putRecord, removeRecord } from "@sinew/data";
import { err } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { isSafeInCloud, SyncEngine, type SyncStatus } from "../src/engine";
import type { SyncTransport, TransportError } from "../src/transport";
import { device, InstantTiming, serverTransport, TestTime } from "./support/direct";
import { SimServer } from "./support/server";
import { uuidOf } from "./support/world";

const key = (n: number) => ({ collection: "weights", id: uuidOf(n) });

function setup() {
  const time = new TestTime();
  const server = new SimServer();
  return { time, server, transport: serverTransport(server, time) };
}

/** A transport that fails `failures` times with `error`, then delegates. */
function flaky(inner: SyncTransport, failures: number, error: TransportError): SyncTransport & { calls: number } {
  const t = {
    calls: 0,
    push(rows: Parameters<SyncTransport["push"]>[0]) {
      t.calls += 1;
      return t.calls <= failures ? Promise.resolve(err(error)) : inner.push(rows);
    },
    pull(cursor: number, limit: number) {
      t.calls += 1;
      return t.calls <= failures ? Promise.resolve(err(error)) : inner.pull(cursor, limit);
    },
  };
  return t;
}

describe("sync cycle", () => {
  it("pushes the outbox, empties it and reports the data safe in the cloud", async () => {
    const { time, server, transport } = setup();
    const a = await device("phone", time, transport);
    await putRecord(a.local.ctx, key(1), { kg: 70 });
    await putRecord(a.local.ctx, key(2), { kg: 71 });
    expect(isSafeInCloud(a.engine.status())).toBe(false);
    const report = await a.engine.sync();
    expect(report.ok && report.value.acknowledged).toBe(2);
    expect(await a.store.outbox()).toEqual([]);
    expect(server.snapshot().size).toBe(2);
    expect(isSafeInCloud(a.engine.status())).toBe(true);
    // Idempotent: a second run changes nothing.
    const again = await a.engine.sync();
    expect(again.ok && again.value).toMatchObject({ acknowledged: 0, pulled: 0 });
  });

  it("splits a large outbox into batches and pulls in pages", async () => {
    const { time, server, transport } = setup();
    const a = await device("phone", time, transport, { policy: { pushBatch: 2, pullLimit: 2 } });
    for (let n = 0; n < 5; n++) await putRecord(a.local.ctx, key(n), { n });
    let pushes = 0;
    const counting: SyncTransport = { push: (rows) => ((pushes += 1), transport.push(rows)), pull: transport.pull };
    const b = await device("tablet", time, counting, { policy: { pullLimit: 2 } });
    expect((await a.engine.sync()).ok).toBe(true);
    expect(server.snapshot().size).toBe(5);
    const pulled = await b.engine.sync();
    expect(pulled.ok && pulled.value.pulled).toBe(5);
    expect((await b.store.allRecords()).length).toBe(5);
    expect(await b.store.cursor()).toBe(5);
    expect(pushes).toBe(0);
  });

  it("applies the winner of a lost conflict and keeps the loser on the server's history", async () => {
    const { time, server, transport } = setup();
    const slow = await device("tablet", time, transport, { skewMs: -10_000 });
    const a = await device("phone", time, transport);
    await putRecord(slow.local.ctx, key(1), { kg: 1 });
    await putRecord(a.local.ctx, key(1), { kg: 2 });
    await a.engine.sync();
    const report = await slow.engine.sync();
    expect(report.ok && report.value.superseded).toBe(1);
    expect((await slow.store.get(key(1)))?.data).toEqual({ kg: 2 });
    expect(await slow.store.outbox()).toEqual([]);
    expect([...server.historyVersions().values()].map((h) => h.reason)).toEqual(["superseded"]);
  });

  it("propagates deletions as tombstones", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, transport);
    const b = await device("tablet", time, transport);
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    await a.engine.sync();
    await b.engine.sync();
    await removeRecord(b.local.ctx, key(1));
    await b.engine.sync();
    await a.engine.sync();
    expect((await a.store.get(key(1)))?.deleted).toBe(true);
    expect(await a.store.list("weights")).toEqual([]);
  });

  it("joins concurrent calls into one run", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, transport);
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    const [first, second] = [a.engine.sync(), a.engine.sync()];
    expect(first).toBe(second);
    expect((await first).ok).toBe(true);
  });

  it("re-sends nothing new after a lost reply: the repeated push is a duplicate and clears the outbox", async () => {
    const { time, server, transport } = setup();
    let lose = true;
    const lossy: SyncTransport = {
      async push(rows) {
        const reply = await transport.push(rows);
        if (!lose) return reply;
        lose = false;
        return err({ code: "network", message: "reply lost" });
      },
      pull: transport.pull,
    };
    const a = await device("phone", time, lossy, { policy: { maxAttempts: 1 } });
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    expect((await a.engine.sync()).ok).toBe(false);
    expect(server.snapshot().size).toBe(1);
    expect((await a.store.outbox()).length).toBe(1);
    const retry = await a.engine.sync();
    expect(retry.ok && retry.value.acknowledged).toBe(1);
    expect(await a.store.outbox()).toEqual([]);
  });

  it("quarantines a pulled row the data layer refuses and still advances the cursor", async () => {
    const { time, server, transport } = setup();
    // The SQL accepts any 1-64 character collection; @sinew/data only lower-case identifiers.
    server.rpc("push_records", { batch: [{ collection: "Weights", id: uuidOf(9), hlc: "001800000000000:000000:pc", deleted: false, data: { kg: 1 } }] }, time.now);
    const a = await device("phone", time, transport);
    const report = await a.engine.sync();
    expect(report.ok && report.value.quarantined).toBe(1);
    expect(await a.store.cursor()).toBe(1);
    expect((await a.store.listQuarantine())[0]?.source).toBe("remote");
  });
});

describe("retries and status", () => {
  it("retries transient failures with full-jitter backoff, then succeeds", async () => {
    const { time, transport } = setup();
    const t = flaky(transport, 2, { code: "network", message: "offline" });
    const a = await device("phone", time, t, { policy: { baseDelayMs: 1_000, maxDelayMs: 30_000, maxAttempts: 4 } });
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    expect((await a.engine.sync()).ok).toBe(true);
    // random() = 0.5: half of 1 s, then half of 2 s.
    expect(a.timing.sleeps).toEqual([500, 1_000]);
  });

  it("goes offline after the last attempt and keeps every pending write", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, flaky(transport, 99, { code: "network", message: "offline" }), { policy: { maxAttempts: 3 } });
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    const result = await a.engine.sync();
    expect(result.ok ? "ok" : result.error.code).toBe("network");
    expect(a.engine.status()).toMatchObject({ state: "offline", pending: 1 });
    expect(a.timing.sleeps.length).toBe(2);
  });

  it.each([
    ["unauthorized", "error"],
    ["rejected-request", "error"],
    ["quota-exceeded", "error"],
    ["rate-limited", "error"],
  ] as const)("does not retry %s", async (code, state) => {
    const { time, transport } = setup();
    const t = flaky(transport, 99, { code, message: "no" });
    const a = await device("phone", time, t);
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    await a.engine.sync();
    expect(t.calls).toBe(1);
    expect(a.engine.status()).toMatchObject({ state, failure: { code } });
    // the person's data stays on the device, still waiting to be sent
    expect(a.engine.status()).toMatchObject({ pending: 1 });
    expect((await a.local.store.outbox()).length).toBe(1);
  });

  it("treats a request with no answer before the deadline as a network failure", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, transport, { policy: { maxAttempts: 1 } });
    const late = new SyncEngine(a.local, transport, { ...new InstantTiming(), withDeadline: () => Promise.resolve({ done: false }), sleep: () => Promise.resolve(), random: () => 0 }, { maxAttempts: 1 });
    const result = await late.sync();
    expect(result.ok ? "ok" : result.error.code).toBe("network");
  });

  it("emits syncing then idle, and counts a local write as pending", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, transport);
    const seen: SyncStatus["state"][] = [];
    a.engine.subscribe((s) => seen.push(s.state));
    await a.engine.sync();
    expect(seen).toEqual(["syncing", "idle"]);
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    await Promise.resolve();
    await Promise.resolve();
    expect(a.engine.status()).toMatchObject({ state: "idle", pending: 1 });
    expect(isSafeInCloud(a.engine.status())).toBe(false);
  });

  it("refuses a batch or page above the server limits", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, transport);
    expect(() => new SyncEngine(a.local, transport, new InstantTiming(), { pushBatch: 501 })).toThrow(RangeError);
    expect(() => new SyncEngine(a.local, transport, new InstantTiming(), { pullLimit: 1001 })).toThrow(RangeError);
  });
});

describe("interruption", () => {
  it("a disposed engine writes nothing more, and a new one finishes the work", async () => {
    const { time, server, transport } = setup();
    let release: (() => void) | undefined;
    const gated: SyncTransport = {
      async push(rows) {
        const reply = await transport.push(rows);
        await new Promise<void>((resolve) => (release = resolve));
        return reply;
      },
      pull: transport.pull,
    };
    const a = await device("phone", time, gated);
    await putRecord(a.local.ctx, key(1), { kg: 1 });
    const running = a.engine.sync();
    // Wait until the push has reached the server and its reply is held.
    for (let turn = 0; turn < 1_000 && release === undefined; turn++) await Promise.resolve();
    a.engine.dispose();
    release?.();
    const result = await running;
    expect(result.ok ? "ok" : result.error.code).toBe("disposed");
    // The server stored the write, but the app «died» before the ack.
    expect(server.snapshot().size).toBe(1);
    expect((await a.store.outbox()).length).toBe(1);
    const restarted = await device("phone", time, transport, { store: a.store });
    const report = await restarted.engine.sync();
    expect(report.ok && report.value.acknowledged).toBe(1);
    expect(await restarted.store.outbox()).toEqual([]);
  });
});

describe("gaps between @sinew/data and push_records (what is still held back is reported, never dropped)", () => {
  it("a live record with null data is now refused locally, so it never reaches the outbox (gap closed by @sinew/data)", async () => {
    // The gap this test used to document is closed: @sinew/data validates a live record like push_records does
    // (data not null unless deleted), so the write is refused before it can block a whole batch.
    const { time, server, transport } = setup();
    const a = await device("phone", time, transport);
    expect((await putRecord(a.local.ctx, key(1), null)).ok).toBe(false);
    expect((await putRecord(a.local.ctx, key(2), { kg: 2 })).ok).toBe(true);
    const report = await a.engine.sync();
    expect(report.ok && report.value.unsendable).toEqual([]);
    expect(server.snapshot().size).toBe(1);
    expect(a.engine.status()).toMatchObject({ pending: 0 });
  });

  it("a stamp whose node is longer than 64 characters (possible from a backup) is held back the same way", async () => {
    const { time, transport } = setup();
    const a = await device("phone", time, transport);
    await a.store.write([{ ...key(1), data: { kg: 1 }, deleted: false, hlc: `001800000000000:000000:${"n".repeat(65)}` }]);
    const report = await a.engine.sync();
    expect(report.ok && report.value.unsendable.length).toBe(1);
  });
});

