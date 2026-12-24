import { createMemoryStore, formatHlc, StorageFullError, type LocalStore, type StoredRecord } from "@sinew/data";
import { describe, expect, it } from "vitest";
import { createStorageAlert, guardStore } from "./storage-alert";

const record = (n: number): StoredRecord => ({ collection: "notes", id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, data: { n }, hlc: formatHlc({ wall: 100 + n, counter: 0, node: "aaaa" }), deleted: false });

/** A store whose writes are refused for lack of space while `full` is true. */
function quotaStore() {
  const inner = createMemoryStore();
  const state = { full: true };
  const store = {
    ...inner,
    write: async (records: readonly StoredRecord[]) => {
      if (state.full) throw new StorageFullError(new Error("QuotaExceededError"));
      return inner.write(records);
    },
  };
  return { store, state };
}

describe("guardStore", () => {
  it("reports a write refused for lack of space, still throws it, and clears the report when a write goes through", async () => {
    const alert = createStorageAlert();
    const { store, state } = quotaStore();
    const guarded = guardStore(store, alert);
    await expect(guarded.write([record(1)])).rejects.toThrow(StorageFullError);
    expect(alert.getSnapshot()).toBe(true);
    // Reading does not prove there is room.
    await guarded.list("notes");
    expect(alert.getSnapshot()).toBe(true);
    state.full = false;
    await guarded.write([record(1)]);
    expect(alert.getSnapshot()).toBe(false);
  });

  it("ignores other failures and leaves the store's own answers untouched", async () => {
    const alert = createStorageAlert();
    const store = { ...createMemoryStore(), write: (async () => Promise.reject(new Error("boom"))) as LocalStore["write"] };
    await expect(guardStore(store, alert).write([record(1)])).rejects.toThrow("boom");
    expect(alert.getSnapshot()).toBe(false);
    expect(guardStore(createMemoryStore({ localOnly: ["x"] }), alert).localOnly.has("x")).toBe(true);
  });

  it("tells subscribers once per change", () => {
    const alert = createStorageAlert();
    let calls = 0;
    const stop = alert.subscribe(() => (calls += 1));
    alert.report();
    alert.report();
    alert.clear();
    stop();
    alert.report();
    expect(calls).toBe(2);
  });
});
