import { describe, expect, it } from "vitest";
import { readStorageStatus, requestPersistentStorage, storageManagerPort, type StoragePort } from "./storage-status";

/** A port whose answers and call counts the test controls. */
function fakePort(initial: { persisted: boolean; grants: boolean; usage?: number; quota?: number }) {
  let persisted = initial.persisted;
  const calls = { persist: 0 };
  const port: StoragePort = {
    persisted: () => Promise.resolve(persisted),
    persist: () => {
      calls.persist += 1;
      persisted = initial.grants;
      return Promise.resolve(persisted);
    },
    estimate: () => Promise.resolve({ ...(initial.usage === undefined ? {} : { usage: initial.usage }), ...(initial.quota === undefined ? {} : { quota: initial.quota }) }),
  };
  return { port, calls };
}

describe("storage status", () => {
  it("reads persistence and quota", async () => {
    const { port } = fakePort({ persisted: true, grants: true, usage: 1_000, quota: 50_000 });
    expect(await readStorageStatus(port)).toEqual({ persistent: true, usageBytes: 1_000, quotaBytes: 50_000 });
  });

  it("keeps unknown apart from zero and from no", async () => {
    const { port } = fakePort({ persisted: false, grants: false });
    expect(await readStorageStatus(port)).toEqual({ persistent: false, usageBytes: null, quotaBytes: null });
    const zero = fakePort({ persisted: false, grants: false, usage: 0, quota: 0 });
    expect(await readStorageStatus(zero.port)).toMatchObject({ usageBytes: 0, quotaBytes: 0 });
  });

  it("reports null, never throws, when the browser lacks or fails the API", async () => {
    expect(await readStorageStatus(storageManagerPort(undefined))).toEqual({ persistent: null, usageBytes: null, quotaBytes: null });
    const failing: StoragePort = { persisted: () => Promise.reject(new Error("denied")), persist: () => Promise.reject(new Error("denied")), estimate: () => Promise.reject(new Error("denied")) };
    expect(await readStorageStatus(failing)).toEqual({ persistent: null, usageBytes: null, quotaBytes: null });
    expect(await requestPersistentStorage(failing)).toEqual({ persistent: null, usageBytes: null, quotaBytes: null });
  });

  it("ignores impossible numbers", async () => {
    const port: StoragePort = { persisted: () => Promise.resolve(true), persist: () => Promise.resolve(true), estimate: () => Promise.resolve({ usage: -5, quota: Number.NaN }) };
    expect(await readStorageStatus(port)).toEqual({ persistent: true, usageBytes: null, quotaBytes: null });
  });
});

describe("requesting persistent storage", () => {
  it("asks once and reports the granted state", async () => {
    const { port, calls } = fakePort({ persisted: false, grants: true });
    expect((await requestPersistentStorage(port)).persistent).toBe(true);
    expect(calls.persist).toBe(1);
  });

  it("reports a refusal as not persistent, so the app can warn", async () => {
    const { port } = fakePort({ persisted: false, grants: false });
    expect((await requestPersistentStorage(port)).persistent).toBe(false);
  });

  it("does not ask again when storage is already persistent", async () => {
    const { port, calls } = fakePort({ persisted: true, grants: true });
    await requestPersistentStorage(port);
    expect(calls.persist).toBe(0);
  });

  it("adapts the browser's StorageManager", async () => {
    const manager = { persisted: () => Promise.resolve(false), persist: () => Promise.resolve(true), estimate: () => Promise.resolve({ usage: 1, quota: 2 }) } as unknown as StorageManager;
    expect(await readStorageStatus(storageManagerPort(manager))).toEqual({ persistent: false, usageBytes: 1, quotaBytes: 2 });
  });
});
