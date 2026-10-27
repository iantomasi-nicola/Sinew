import "fake-indexeddb/auto";
import { openIndexedDbStore } from "@sinew/data";
import fc from "fast-check";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { config, MAX_FUTURE_SKEW_MS, RUNS, scenario } from "./support/arbitraries";
import { violations } from "./support/invariants";
import { simulate } from "./support/world";

let databases = 0;
const idb = config({ openStore: () => openIndexedDbStore(`sync-sim-${databases++}`) });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe("the real client on IndexedDB (fake-indexeddb)", () => {
  it("keeps every invariant under a hostile network", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        expect(violations(await simulate(s, idb), MAX_FUTURE_SKEW_MS)).toEqual([]);
      }),
      { numRuns: Math.max(20, Math.floor(RUNS / 10)) },
    );
  }, 120_000);

  it("gives the same outcome as the memory store for the same scenario", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const onDisk = await simulate(s, idb);
        const inMemory = await simulate(s, config());
        expect([...onDisk.server.snapshot().values()]).toEqual([...inMemory.server.snapshot().values()]);
        expect(onDisk.writes).toEqual(inMemory.writes);
      }),
      { numRuns: 40 },
    );
  }, 120_000);
});
