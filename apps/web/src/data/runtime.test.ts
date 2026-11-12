import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { putRecord } from "@sinew/data";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryKeyValue } from "../test-support/runtime";
import { DATABASE_NAME, deviceNode, startBrowserRuntime } from "./runtime";

const NOTE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** A connection opened with the bare browser API, the way another tab or another build would. */
const connect = (version: number, upgrade: (db: IDBDatabase) => void = () => undefined): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, version);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the browser start", () => {
  it("opens the IndexedDB archive, and what was written is there after a restart", async () => {
    const first = await startBrowserRuntime({} as ImportMetaEnv);
    expect(first.durable).toBe(true);
    await putRecord(first.data.ctx, { collection: "sandbox", id: NOTE }, { text: "kept" });
    first.sync.dispose();

    const second = await startBrowserRuntime({} as ImportMetaEnv);
    expect(second.durable).toBe(true);
    expect((await second.data.store.list("sandbox")).map((r) => r.id)).toEqual([NOTE]);
    second.sync.dispose();
  });

  it("without IndexedDB the data lives in memory and the runtime says so", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const runtime = await startBrowserRuntime({} as ImportMetaEnv);
    expect(runtime.durable).toBe(false);
    await putRecord(runtime.data.ctx, { collection: "sandbox", id: NOTE }, { text: "gone on reload" });
    expect(await runtime.data.store.list("sandbox")).toHaveLength(1);
    runtime.sync.dispose();
  });

  it("an IndexedDB that refuses to open (private mode, blocked storage) also falls back to memory", async () => {
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
    const runtime = await startBrowserRuntime({} as ImportMetaEnv);
    expect(runtime.durable).toBe(false);
    runtime.sync.dispose();
  });

  it("a database written by a newer build is NOT replaced by memory: the start fails with a clear code and the data on disk is untouched", async () => {
    const future = await connect(5, (db) => void db.createObjectStore("records", { keyPath: ["collection", "id"] }));
    const write = future.transaction("records", "readwrite");
    write.objectStore("records").put({ collection: "sandbox", id: NOTE, data: { text: "newer" }, hlc: "000000000000001:000000:dev-a", deleted: false });
    await new Promise((done) => (write.oncomplete = done));
    future.close();

    await expect(startBrowserRuntime({} as ImportMetaEnv)).rejects.toMatchObject({ name: "StoreOpenError", code: "newer-than-code" });

    const disk = await connect(5);
    const count = disk.transaction("records").objectStore("records").count();
    await new Promise((done) => (count.onsuccess = done));
    expect(count.result).toBe(1);
    disk.close();
  });

  it("when another tab upgrades the schema the connection closes and this tab reloads onto the new version", async () => {
    const reload = vi.fn();
    const runtime = await startBrowserRuntime({} as ImportMetaEnv, { reload });
    const upgraded = await connect(2);
    expect(reload).toHaveBeenCalledTimes(1);
    upgraded.close();
    runtime.sync.dispose();
  });

  it("is local-only when the build has no Supabase configuration, and when it is unusable", async () => {
    const none = await startBrowserRuntime({} as ImportMetaEnv);
    expect(none.sync.getSnapshot()).toMatchObject({ configured: false, auth: "signed-out" });
    none.sync.dispose();
    const broken = await startBrowserRuntime({ VITE_SUPABASE_URL: "not a url", VITE_SUPABASE_PUBLISHABLE_KEY: "k" } as unknown as ImportMetaEnv);
    expect(broken.sync.getSnapshot().configured).toBe(false);
    broken.sync.dispose();
  });

  it("with a configuration it starts signed out, without loading the Supabase client or touching the network", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const runtime = await startBrowserRuntime({ VITE_SUPABASE_URL: "https://project.example.test", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_placeholder" } as unknown as ImportMetaEnv);
    await vi.waitFor(() => expect(runtime.sync.getSnapshot()).toMatchObject({ configured: true, auth: "signed-out" }));
    expect(fetchSpy).not.toHaveBeenCalled();
    runtime.sync.dispose();
  });
});

describe("the device identity", () => {
  it("is drawn once and kept", () => {
    const kv = memoryKeyValue();
    const first = deviceNode(kv);
    expect(first).toMatch(/^[0-9a-z-]{1,64}$/);
    expect(deviceNode(kv)).toBe(first);
  });

  it("is replaced when what was saved cannot be a stamp node", () => {
    const kv = memoryKeyValue();
    kv.set("sinew.node", "NOT VALID!");
    expect(deviceNode(kv)).toMatch(/^[0-9a-z-]{1,64}$/);
  });
});
