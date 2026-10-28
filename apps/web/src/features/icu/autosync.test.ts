import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { createFetchIcuClient } from "./client";
import { isDue, RETRY_PAUSE_MS, startIcuAutoSync } from "./autosync";
import { resetIcuStatus } from "./state";
import { REFRESH_MS } from "./sync";
import { answers, connect, fakeFetch, NOW } from "./test-support";

beforeEach(() => {
  localStorage.clear();
  resetIcuStatus();
});
afterEach(() => vi.useRealTimers());

describe("when the automatic read is due", () => {
  it("at the first open, after 30 minutes, and not while the last attempt is under a minute old", () => {
    expect(isDue({ lastOkAt: null, lastAttemptAt: null }, NOW)).toBe(true);
    expect(isDue({ lastOkAt: NOW - REFRESH_MS + 1, lastAttemptAt: NOW - REFRESH_MS + 1 }, NOW)).toBe(false);
    expect(isDue({ lastOkAt: NOW - REFRESH_MS, lastAttemptAt: NOW - REFRESH_MS }, NOW)).toBe(true);
    expect(isDue({ lastOkAt: null, lastAttemptAt: NOW - RETRY_PAUSE_MS + 1 }, NOW)).toBe(false);
    expect(isDue({ lastOkAt: null, lastAttemptAt: NOW - RETRY_PAUSE_MS }, NOW)).toBe(true);
  });
});

describe("automatic read", () => {
  it("reads once at the open when credentials exist, and does not read again within 30 minutes", async () => {
    const test = await createTestRuntime();
    await connect(test);
    const fake = fakeFetch(() => answers());
    const stop = startIcuAutoSync(test.runtime, { client: createFetchIcuClient({ fetch: fake.fetch }), now: () => NOW, online: () => true });
    await vi.waitFor(() => expect(fake.calls).toHaveLength(3));
    window.dispatchEvent(new Event("online"));
    await new Promise((r) => setTimeout(r, 20));
    expect(fake.calls).toHaveLength(3);
    stop();
  });

  it("does nothing, and asks nothing, without credentials", async () => {
    const test = await createTestRuntime();
    const fake = fakeFetch(() => answers());
    const stop = startIcuAutoSync(test.runtime, { client: createFetchIcuClient({ fetch: fake.fetch }), now: () => NOW, online: () => true });
    await new Promise((r) => setTimeout(r, 20));
    expect(fake.calls).toHaveLength(0);
    stop();
  });
});
