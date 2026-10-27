import { createMemoryStore, type LocalStore } from "@sinew/data";
import { SyncEngine, type SyncPolicy } from "../../src/engine";
import { openSyncedData, type SyncedData } from "../../src/local";
import type { Deadline, SyncTiming } from "../../src/timing";
import { createRpcTransport, type SyncTransport } from "../../src/transport";
import { SimServer } from "./server";
import { EPOCH_MS } from "./world";

/** A perfect network for unit tests: calls answer at once, sleeps are recorded and skipped. */
export class InstantTiming implements SyncTiming {
  readonly sleeps: number[] = [];

  sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return Promise.resolve();
  }

  async withDeadline<T>(work: Promise<T>): Promise<Deadline<T>> {
    return { done: true, value: await work };
  }

  random(): number {
    return 0.5;
  }
}

/** Shared true time of a unit test (epoch ms). */
export class TestTime {
  now = EPOCH_MS;
}

export function serverTransport(server: SimServer, time: TestTime): SyncTransport {
  return createRpcTransport((fn, args) => Promise.resolve(server.rpc(fn, structuredClone(args), time.now)));
}

export interface TestDevice {
  readonly store: LocalStore;
  readonly local: SyncedData;
  readonly engine: SyncEngine;
  readonly timing: InstantTiming;
}

let ids = 0;

export async function device(
  node: string,
  time: TestTime,
  transport: SyncTransport,
  options: { readonly skewMs?: number; readonly store?: LocalStore; readonly policy?: Partial<SyncPolicy> } = {},
): Promise<TestDevice> {
  const store = options.store ?? createMemoryStore();
  const local = await openSyncedData({
    store,
    node,
    now: () => time.now + (options.skewMs ?? 0),
    newId: () => `20000000-0000-4000-8000-${(ids++).toString(16).padStart(12, "0")}`,
    randomBytes: (length) => new Uint8Array(length),
  });
  const timing = new InstantTiming();
  return { store, local, timing, engine: new SyncEngine(local, transport, timing, options.policy) };
}
