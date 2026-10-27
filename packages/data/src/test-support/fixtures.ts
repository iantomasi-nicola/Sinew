import { HlcClock } from "../hlc";
import type { DataContext } from "../context";
import type { CollectionSchemas, StoredRecord } from "../record";
import type { LocalStore } from "../store";

/** Synthetic fixtures only: ids and values are made up, nothing comes from a real backup. */
export const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export const stamp = (wall: number, counter = 0, node = "dev-a"): string =>
  `${String(wall).padStart(15, "0")}:${String(counter).padStart(6, "0")}:${node}`;

export function record(n: number, wall: number, overrides: Partial<StoredRecord> = {}): StoredRecord {
  return { collection: "weights", id: uuid(n), data: { kg: 70 + n }, hlc: stamp(wall), deleted: false, ...overrides };
}

export const NOW = 1_700_000_000_000;

export interface TestContext extends DataContext {
  /** Move the injected time (epoch ms). */
  setNow(ms: number): void;
}

/** A deterministic context: counting ids, controllable time, and a clock driven by that time. */
export function makeContext(store: LocalStore, options: { node?: string; schemas?: CollectionSchemas } = {}): TestContext {
  let now = NOW;
  let ids = 1_000;
  let bytes = 0;
  const physical = (): number => now;
  return {
    store,
    clock: new HlcClock(options.node ?? "dev-a", physical),
    newId: () => uuid(ids++),
    now: physical,
    randomBytes: (length) => Uint8Array.from({ length }, () => bytes++ % 256),
    ...(options.schemas === undefined ? {} : { schemas: options.schemas }),
    setNow: (ms) => {
      now = ms;
    },
  };
}
