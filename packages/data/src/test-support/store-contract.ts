import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { compareHlc } from "../hlc";
import type { StoredRecord } from "../record";
import type { LocalStore, QuarantineEntry } from "../store";
import { record, stamp, uuid } from "./fixtures";

const KEY = { collection: "weights", id: uuid(1) };

/**
 * The behaviour every `LocalStore` must have. It runs against the in-memory
 * store and against IndexedDB, so the sync engine can be proven on the first
 * and shipped on the second. `runs` bounds the property tests (IndexedDB is slower).
 */
export function runStoreContract(label: string, open: () => Promise<LocalStore>, runs: number): void {
  describe(`LocalStore contract: ${label}`, () => {
    describe("local writes", () => {
      it("updates the archive and the outbox together", async () => {
        const store = await open();
        const r = record(1, 100);
        expect(await store.write([r])).toEqual(["written"]);
        expect(await store.get(KEY)).toEqual(r);
        expect(await store.outbox()).toEqual([r]);
      });

      it("keeps only the latest version per key in the outbox", async () => {
        const store = await open();
        await store.write([record(1, 100)]);
        const latest = record(1, 200, { data: { kg: 99 } });
        await store.write([latest]);
        expect(await store.outbox()).toEqual([latest]);
      });

      it("reports a write that is not newer as stale and changes nothing", async () => {
        const store = await open();
        const current = record(1, 200);
        await store.write([current]);
        expect(await store.write([record(1, 100, { data: { kg: 1 } }), current])).toEqual(["stale", "stale"]);
        expect(await store.get(KEY)).toEqual(current);
        expect(await store.outbox()).toEqual([current]);
      });

      it("resolves repeated keys inside one batch by stamp", async () => {
        const store = await open();
        const newer = record(1, 300, { data: { kg: 3 } });
        expect(await store.write([record(1, 100), newer, record(1, 200)])).toEqual(["written", "written", "stale"]);
        expect(await store.get(KEY)).toEqual(newer);
        expect(await store.outbox()).toEqual([newer]);
      });

      it("returns the outbox oldest stamp first", async () => {
        const store = await open();
        await store.write([record(1, 300), record(2, 100), record(3, 200)]);
        expect((await store.outbox()).map((r) => r.hlc)).toEqual([stamp(100), stamp(200), stamp(300)]);
      });

      it("stores copies: changing what was passed or returned never changes the store", async () => {
        const store = await open();
        const input = { ...record(1, 100), data: { nested: { kg: 70 } } };
        await store.write([input]);
        input.data.nested.kg = 0;
        const read = await store.get(KEY);
        (read?.data as { nested: { kg: number } }).nested.kg = -1;
        expect((await store.get(KEY))?.data).toEqual({ nested: { kg: 70 } });
      });
    });

    describe("reading", () => {
      it("hides tombstones from lists but not from get or an explicit request", async () => {
        const store = await open();
        const live = record(1, 100);
        const dead = record(2, 100, { data: null, deleted: true });
        await store.write([live, dead]);
        expect(await store.list("weights")).toEqual([live]);
        expect(await store.list("weights", { includeDeleted: true })).toEqual([live, dead]);
        expect(await store.get({ collection: "weights", id: uuid(2) })).toEqual(dead);
      });

      it("keeps collections apart and lists by id", async () => {
        const store = await open();
        const a = record(2, 100);
        const b = record(1, 100);
        const other = record(3, 100, { collection: "meals" });
        await store.write([a, b, other]);
        expect(await store.list("weights")).toEqual([b, a]);
        expect(await store.list("meals")).toEqual([other]);
        expect(await store.list("nothing")).toEqual([]);
        expect(await store.allRecords()).toEqual([other, b, a]);
      });

      it("distinguishes null from a missing record", async () => {
        const store = await open();
        await store.write([record(1, 100, { data: null })]);
        expect((await store.get(KEY))?.data).toBeNull();
        expect(await store.get({ collection: "weights", id: uuid(9) })).toBeUndefined();
      });

      it("reports the highest stamp", async () => {
        const store = await open();
        expect(await store.maxHlc()).toBeNull();
        await store.write([record(1, 100), record(2, 300), record(3, 200)]);
        expect(await store.maxHlc()).toBe(stamp(300));
      });
    });

    describe("acknowledgement", () => {
      it("clears the entry only when the stamp is the one still pending", async () => {
        const store = await open();
        await store.write([record(1, 100)]);
        const newer = record(1, 200);
        await store.write([newer]);
        // The server confirms the OLD version: the newer local write must survive.
        expect(await store.markAcknowledged(KEY, stamp(100))).toBe(false);
        expect(await store.outbox()).toEqual([newer]);
        expect(await store.markAcknowledged(KEY, stamp(200))).toBe(true);
        expect(await store.outbox()).toEqual([]);
        expect(await store.get(KEY)).toEqual(newer);
      });

      it("ignores an acknowledgement for a key that is not pending", async () => {
        const store = await open();
        expect(await store.markAcknowledged(KEY, stamp(100))).toBe(false);
      });

      it("never loses a newer write to an older acknowledgement (property)", async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.integer({ min: 1, max: 8 }),
            fc.array(fc.integer({ min: 0, max: 7 }), { maxLength: 12 }),
            async (writes, acks) => {
              const store = await open();
              const versions = Array.from({ length: writes }, (_, i) => record(1, 100 + i, { data: { v: i } }));
              for (const v of versions) await store.write([v]);
              for (const a of acks) await store.markAcknowledged(KEY, stamp(100 + a));
              const latest = stamp(100 + writes - 1);
              const pending = await store.outbox();
              const latestAcked = acks.includes(writes - 1);
              // The latest version is gone only if exactly its own stamp was acknowledged.
              expect(pending.some((r) => r.hlc === latest)).toBe(!latestAcked);
              expect((await store.get(KEY))?.hlc).toBe(latest);
            },
          ),
          { numRuns: runs },
        );
      });
    });

    describe("restamp", () => {
      it("moves an unconfirmed write to a new stamp in the outbox and the archive together", async () => {
        const store = await open();
        await store.write([record(1, 100, { data: { v: 1 } })]);
        const done = await store.restamp([{ ...KEY, from: stamp(100), to: stamp(500) }]);
        expect(done).toEqual([{ ...KEY, from: stamp(100), to: stamp(500) }]);
        expect((await store.outbox()).map((r) => r.hlc)).toEqual([stamp(500)]);
        expect((await store.get(KEY))?.hlc).toBe(stamp(500));
        expect((await store.get(KEY))?.data).toEqual({ v: 1 });
        expect(await store.maxHlc()).toBe(stamp(500));
      });

      it("skips a key that is no longer pending with that stamp (confirmed, or rewritten meanwhile)", async () => {
        const store = await open();
        await store.write([record(1, 100)]);
        await store.markAcknowledged(KEY, stamp(100));
        expect(await store.restamp([{ ...KEY, from: stamp(100), to: stamp(500) }])).toEqual([]);
        await store.write([record(1, 200, { data: { v: 2 } })]);
        expect(await store.restamp([{ ...KEY, from: stamp(100), to: stamp(500) }])).toEqual([]);
        expect((await store.get(KEY))?.hlc).toBe(stamp(200));
      });

      it("does not let a restamp overwrite a newer remote version unless its new stamp is newer", async () => {
        const store = await open();
        await store.write([record(1, 100, { data: { v: "local" } })]);
        await store.applyRemote([record(1, 400, { data: { v: "remote" } })]);
        await store.restamp([{ ...KEY, from: stamp(100), to: stamp(300) }]);
        expect((await store.get(KEY))?.data).toEqual({ v: "remote" });
        expect((await store.outbox()).map((r) => r.hlc)).toEqual([stamp(300)]);
        await store.restamp([{ ...KEY, from: stamp(300), to: stamp(600) }]);
        expect((await store.get(KEY))?.data).toEqual({ v: "local" });
      });

      it("applies several changes at once and is all-or-nothing in effect (every listed key moves)", async () => {
        const store = await open();
        await store.write([record(1, 100), record(2, 110), record(3, 120)]);
        const changes = [1, 2, 3].map((n, i) => ({ collection: record(n, 1).collection, id: record(n, 1).id, from: stamp(100 + i * 10), to: stamp(900 + i) }));
        expect(await store.restamp(changes)).toEqual(changes);
        expect((await store.outbox()).map((r) => r.hlc)).toEqual([stamp(900), stamp(901), stamp(902)]);
      });
    });

    describe("remote rows and the cursor", () => {
      it("applies a newer row, ignores an older or equal one, and leaves the outbox alone", async () => {
        const store = await open();
        const local = record(1, 200);
        await store.write([local]);
        expect(await store.applyRemote([record(1, 100, { data: { kg: 1 } }), local])).toEqual({ applied: 0, ignored: 2 });
        const remote = record(1, 300, { data: { kg: 2 } });
        expect(await store.applyRemote([remote])).toEqual({ applied: 1, ignored: 0 });
        expect(await store.get(KEY)).toEqual(remote);
        expect(await store.outbox()).toEqual([local]);
      });

      it("persists the cursor with the rows and never moves it back", async () => {
        const store = await open();
        expect(await store.cursor()).toBe(0);
        await store.applyRemote([record(1, 100)], 7);
        expect(await store.cursor()).toBe(7);
        await store.applyRemote([], 3);
        expect(await store.cursor()).toBe(7);
        await store.applyRemote([record(2, 100)]);
        expect(await store.cursor()).toBe(7);
      });

      const rows = fc
        .array(fc.record({ n: fc.integer({ min: 1, max: 4 }), wall: fc.integer({ min: 1, max: 30 }), counter: fc.integer({ min: 0, max: 2 }), node: fc.constantFrom("a", "b") }), { maxLength: 25 })
        .map((items): StoredRecord[] =>
          // The data is a function of the stamp, as in life: one stamp is one write.
          items.map(({ n, wall, counter, node }) => ({ collection: "weights", id: uuid(n), data: { from: `${wall}.${counter}.${node}` }, hlc: stamp(wall, counter, node), deleted: false })),
        );

      const winners = (input: readonly StoredRecord[]): StoredRecord[] => {
        const best = new Map<string, StoredRecord>();
        for (const r of input) {
          const current = best.get(r.id);
          if (current === undefined || compareHlc(r.hlc, current.hlc) > 0) best.set(r.id, r);
        }
        return [...best.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
      };

      it("converges to the highest stamp per key whatever the order or batching (property)", async () => {
        await fc.assert(
          fc.asyncProperty(rows, fc.array(fc.nat(), { minLength: 25, maxLength: 25 }), fc.integer({ min: 1, max: 6 }), async (input, sortKeys, batch) => {
            const forward = await open();
            const scrambled = await open();
            for (let i = 0; i < input.length; i += batch) await forward.applyRemote(input.slice(i, i + batch));
            // A permutation driven by generated keys, so a failure is reproducible from its seed.
            const order = input.map((row, i) => ({ row, key: sortKeys[i] ?? 0 })).sort((a, b) => a.key - b.key).map((x) => x.row);
            for (const row of order) await scrambled.applyRemote([row]);
            expect(await forward.allRecords()).toEqual(winners(input));
            expect(await scrambled.allRecords()).toEqual(winners(input));
          }),
          { numRuns: runs },
        );
      });

      it("applying the same rows twice equals applying them once (property)", async () => {
        await fc.assert(
          fc.asyncProperty(rows, async (input) => {
            const once = await open();
            const twice = await open();
            await once.applyRemote(input, 5);
            await twice.applyRemote(input, 5);
            const second = await twice.applyRemote(input, 5);
            expect(second.applied).toBe(0);
            expect(await twice.allRecords()).toEqual(await once.allRecords());
            expect(await twice.cursor()).toBe(await once.cursor());
          }),
          { numRuns: runs },
        );
      });
    });

    describe("quarantine", () => {
      const entry = (id: number, at: number): QuarantineEntry => ({ id: uuid(id), source: "remote", code: "invalid-record", reason: "hlc: missing", payload: { collection: "weights", note: [1, null] }, quarantinedAt: at });

      it("keeps the original payload and lists oldest first until removed", async () => {
        const store = await open();
        await store.quarantine([entry(2, 20), entry(1, 10)]);
        expect(await store.listQuarantine()).toEqual([entry(1, 10), entry(2, 20)]);
        await store.removeQuarantine(uuid(1));
        expect(await store.listQuarantine()).toEqual([entry(2, 20)]);
      });
    });

    describe("restore points", () => {
      it("stores the previous state, then overwrites, in one step", async () => {
        const store = await open();
        const before = record(1, 100);
        await store.write([before]);
        await store.applyRemote([], 4);
        const next = record(2, 500);
        const point = await store.replaceAll({ records: [next], outbox: [], cursor: 0 }, { id: uuid(50), createdAt: 9, reason: "restore" });
        expect(point).toEqual({ id: uuid(50), createdAt: 9, reason: "restore", recordCount: 1 });
        expect(await store.allRecords()).toEqual([next]);
        expect(await store.outbox()).toEqual([]);
        expect(await store.cursor()).toBe(0);
        const saved = await store.getRestorePoint(uuid(50));
        expect(saved?.snapshot).toEqual({ records: [before], outbox: [before], cursor: 4 });
        expect(await store.listRestorePoints()).toEqual([point]);
        await store.deleteRestorePoint(uuid(50));
        expect(await store.getRestorePoint(uuid(50))).toBeUndefined();
      });
    });

    describe("device secrets", () => {
      it("are kept apart from the archive, the outbox and restore points", async () => {
        const store = await open();
        await store.setSecret("intervals", "synthetic-key");
        await store.setSecret("ai", "other-synthetic");
        await store.deleteSecret("ai");
        expect(await store.secrets()).toEqual({ intervals: "synthetic-key" });
        await store.write([record(1, 100)]);
        await store.replaceAll({ records: [], outbox: [], cursor: 0 }, { id: uuid(51), createdAt: 1, reason: "restore" });
        expect(JSON.stringify(await store.allRecords())).not.toContain("synthetic-key");
        expect(JSON.stringify(await store.getRestorePoint(uuid(51)))).not.toContain("synthetic-key");
        expect(await store.secrets()).toEqual({ intervals: "synthetic-key" });
      });
    });
  });
}
