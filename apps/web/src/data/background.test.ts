import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AFTER_FIRST_SCREEN_MS } from "../startup-delay";
import type { AppRuntime } from "./types";

const guardAiHosts = vi.fn();
const startIcuAutoSync = vi.fn();
const startPhotoSync = vi.fn();
const startReminders = vi.fn();
const startSyncPolling = vi.fn();
vi.mock("../security/ai-host", () => ({ guardAiHosts }));
vi.mock("../features/icu/autosync", () => ({ startIcuAutoSync }));
vi.mock("../features/foods/photo/autosync", () => ({ startPhotoSync }));
vi.mock("../features/nutrition/reminders/runner", () => ({ startReminders }));
vi.mock("../sync/poll", () => ({ startSyncPolling }));

const runtime = {} as AppRuntime;

describe("the work that keeps running in the background", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const mock of [guardAiHosts, startIcuAutoSync, startPhotoSync, startReminders, startSyncPolling]) mock.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("closes the AI hosts at once, and starts sync and reminders only after the first screen has had its time", async () => {
    const { startBackground } = await import("./background");
    startBackground(runtime);
    await vi.advanceTimersByTimeAsync(0);
    expect(guardAiHosts).toHaveBeenCalledWith(runtime);
    expect(startIcuAutoSync).not.toHaveBeenCalled();
    expect(startPhotoSync).not.toHaveBeenCalled();
    expect(startReminders).not.toHaveBeenCalled();
    expect(startSyncPolling).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(AFTER_FIRST_SCREEN_MS);
    expect(startIcuAutoSync).toHaveBeenCalledWith(runtime);
    expect(startPhotoSync).toHaveBeenCalledWith(runtime);
    expect(startReminders).toHaveBeenCalledWith(runtime);
    expect(startSyncPolling).toHaveBeenCalledWith(runtime);
  });
});
