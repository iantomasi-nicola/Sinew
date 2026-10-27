import "fake-indexeddb/auto";
import { putRecord } from "@sinew/data";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryKeyValue } from "../test-support/runtime";
import { deviceNode, startBrowserRuntime } from "./runtime";

const NOTE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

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
