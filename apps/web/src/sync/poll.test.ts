import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRuntime, SyncSnapshot } from "../data/types";
import { CHECK_MS, RATE_LIMIT_RETRY_MS, startSyncPolling } from "./poll";

type Engine = SyncSnapshot["engine"];

function fakeRuntime(initial: Partial<SyncSnapshot> = {}) {
  let snapshot = { configured: true, auth: "signed-in", email: "x", link: "synced", preview: null, engine: { state: "idle", pending: 0, lastSyncedAt: 1 }, lastSyncedAt: 1, busy: false, applied: null, ...initial } as SyncSnapshot;
  const listeners = new Set<() => void>();
  const syncNow = vi.fn(async () => undefined);
  const runtime = { sync: { getSnapshot: () => snapshot, subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)), syncNow } } as unknown as AppRuntime;
  const set = (engine: Engine) => {
    snapshot = { ...snapshot, engine };
    listeners.forEach((l) => l());
  };
  return { runtime, syncNow, set };
}

const state = { visible: true, online: true };
const deps = { visible: () => state.visible, online: () => state.online };

describe("a device that stays open keeps up with the others (SNW-2402)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.visible = true;
    state.online = true;
  });
  afterEach(() => vi.useRealTimers());

  it("syncs every few minutes while the page is visible and online, and stops when stopped", async () => {
    const { runtime, syncNow } = fakeRuntime();
    const stop = startSyncPolling(runtime, deps);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(syncNow).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(syncNow).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(CHECK_MS * 3);
    expect(syncNow).toHaveBeenCalledTimes(2);
  });

  it("does nothing with the page hidden, offline, signed out, not linked yet or while a sync is already running", async () => {
    const hidden = fakeRuntime();
    state.visible = false;
    startSyncPolling(hidden.runtime, deps);
    state.visible = true;
    state.online = false;
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(hidden.syncNow).not.toHaveBeenCalled();
    state.online = true;
    const out = fakeRuntime({ auth: "signed-out", link: null });
    startSyncPolling(out.runtime, deps);
    const unlinked = fakeRuntime({ link: "unlinked" });
    startSyncPolling(unlinked.runtime, deps);
    const busy = fakeRuntime({ engine: { state: "syncing", pending: 2 } });
    startSyncPolling(busy.runtime, deps);
    await vi.advanceTimersByTimeAsync(CHECK_MS);
    expect(out.syncNow).not.toHaveBeenCalled();
    expect(unlinked.syncNow).not.toHaveBeenCalled();
    expect(busy.syncNow).not.toHaveBeenCalled();
  });

  it("after «too many requests» it tries again by itself, once, after a pause, and not before", async () => {
    const { runtime, syncNow, set } = fakeRuntime();
    startSyncPolling(runtime, deps);
    set({ state: "error", pending: 3, failure: { code: "rate-limited", message: "slow down" } });
    set({ state: "error", pending: 3, failure: { code: "rate-limited", message: "slow down" } });
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_RETRY_MS - 1);
    expect(syncNow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it("other failures wait for the next cycle: no retry loop on a rejected or full account", async () => {
    const { runtime, syncNow, set } = fakeRuntime();
    startSyncPolling(runtime, deps);
    set({ state: "error", pending: 3, failure: { code: "quota-exceeded", message: "full" } });
    await vi.advanceTimersByTimeAsync(RATE_LIMIT_RETRY_MS + 1000);
    expect(syncNow).not.toHaveBeenCalled();
  });
});
