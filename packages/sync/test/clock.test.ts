import { createMemoryStore, putRecord } from "@sinew/data";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { stampAt, SyncClock, wallOf } from "../src/clock";
import { openSyncedData } from "../src/local";
import { backoffDelay } from "../src/timing";
import { EPOCH_MS, uuidOf } from "./support/world";

const WINDOW = 60_000;
const key = (n: number) => ({ collection: "records", id: uuidOf(n) });

/** A device whose clock error can change, over a fresh memory store. */
async function phone(skewMs: number) {
  let skew = skewMs;
  let now = EPOCH_MS;
  let ids = 0;
  const store = createMemoryStore();
  const local = await openSyncedData({
    store,
    node: "c0",
    now: () => now + skew,
    newId: () => uuidOf(1_000 + ids++),
    randomBytes: (n) => new Uint8Array(n),
  });
  return {
    store,
    local,
    jump: (ms: number) => (skew += ms),
    advance: (ms: number) => (now += ms),
    now: () => now,
  };
}

describe("SyncClock", () => {
  it("follows server time once it has seen a reply, whatever the device clock says", () => {
    let device = EPOCH_MS + 7_200_000;
    const clock = new SyncClock("c0", () => device, null);
    clock.correctOffset(EPOCH_MS);
    expect(wallOf(clock.tick())).toBe(EPOCH_MS);
    device += 10;
    expect(wallOf(clock.tick())).toBe(EPOCH_MS + 10);
  });

  it("starts above the archive maximum, like seedClock", () => {
    const highest = stampAt(EPOCH_MS + 5_000, 3, "other");
    const clock = new SyncClock("c0", () => EPOCH_MS, highest);
    expect(clock.tick() > highest).toBe(true);
  });

  it("refuses a node id the server would refuse", () => {
    expect(() => new SyncClock("Phone", () => 0, null)).toThrow(RangeError);
    expect(() => new SyncClock("n".repeat(65), () => 0, null)).toThrow(RangeError);
  });

  it("never rewinds below a confirmed stamp", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 7_200_000 }), fc.integer({ min: -60_000, max: 60_000 }), (ahead, confirmedAt) => {
        const clock = new SyncClock("c0", () => EPOCH_MS + ahead, null);
        const confirmed = stampAt(EPOCH_MS + confirmedAt, 7, "other");
        clock.confirm(confirmed);
        clock.rewind(EPOCH_MS, WINDOW);
        expect(clock.tick() > confirmed).toBe(true);
      }),
    );
  });
});

describe("re-stamping after a future-clock rejection (from the R1 spike, on the real store)", () => {
  it("stays above a possibly stored write whose acknowledgement was lost", async () => {
    const d = await phone(45_000);
    const first = await putRecord(d.local.ctx, key(0), { v: 1 });
    // The push of `first` reached the server, but its reply was lost.
    d.jump(7_200_000);
    const second = await putRecord(d.local.ctx, key(0), { v: 2 });
    const [restamp] = await d.local.store.restampFuture(d.now() + 1_000, WINDOW);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok || restamp === undefined) throw new Error("setup");
    expect(restamp.from).toBe(second.value.hlc);
    expect(restamp.to > first.value.hlc).toBe(true);
    expect(wallOf(restamp.to)).toBeLessThanOrEqual(d.now() + 1_000 + WINDOW);
    expect((await d.store.get(key(0)))?.hlc).toBe(restamp.to);
    expect((await d.store.outbox()).map((r) => r.hlc)).toEqual([restamp.to]);
  });

  it("re-stamps only writes outside the window, keeping the device's write order", async () => {
    // Found by the R1 simulator: re-stamping every pending write moved an
    // acceptable (possibly already stored) write after later writes.
    const d = await phone(0);
    const acceptable = await putRecord(d.local.ctx, key(0), { v: 1 });
    d.jump(7_200_000);
    await putRecord(d.local.ctx, key(1), { v: 2 });
    await putRecord(d.local.ctx, key(2), { v: 3 });
    const restamps = await d.local.store.restampFuture(d.now() + 10, WINDOW);
    expect(restamps.map((r) => r.id)).toEqual([uuidOf(1), uuidOf(2)]);
    if (!acceptable.ok) throw new Error("setup");
    const [one, two] = restamps;
    expect(one !== undefined && one.to > acceptable.value.hlc).toBe(true);
    expect(one !== undefined && two !== undefined && one.to < two.to).toBe(true);
    expect((await d.store.outbox()).map((r) => r.id)).toEqual([uuidOf(0), uuidOf(1), uuidOf(2)]);
    // The temporary restore point of the re-stamp is gone.
    expect(await d.store.listRestorePoints()).toEqual([]);
  });

  it("keeps a newer local version that replaced the re-stamped entry's record", async () => {
    const d = await phone(7_200_000);
    await putRecord(d.local.ctx, key(0), { v: 1 });
    const pendingBefore = await d.store.outbox();
    // A remote version newer than anything this device stamped arrives meanwhile.
    const remote = { ...key(0), data: { v: 9 }, deleted: false, hlc: stampAt(EPOCH_MS + 9_000_000, 0, "zz") };
    await d.store.applyRemote([remote]);
    const [restamp] = await d.local.store.restampFuture(d.now(), WINDOW);
    expect(restamp?.from).toBe(pendingBefore[0]?.hlc);
    expect((await d.store.get(key(0)))?.data).toEqual({ v: 9 });
  });

  it("does nothing when every pending write is inside the window", async () => {
    const d = await phone(30_000);
    await putRecord(d.local.ctx, key(0), { v: 1 });
    expect(await d.local.store.restampFuture(d.now(), WINDOW)).toEqual([]);
  });
});

describe("backoffDelay", () => {
  it("stays within the exponential ceiling and the cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 20 }), fc.double({ min: 0, max: 0.999999, noNaN: true }), (attempt, random) => {
        const delay = backoffDelay({ maxAttempts: 9, baseDelayMs: 100, maxDelayMs: 5_000 }, attempt, random);
        expect(delay).toBeGreaterThanOrEqual(0);
        expect(delay).toBeLessThan(Math.min(5_000, 100 * 2 ** (attempt - 1)));
      }),
    );
  });
});
