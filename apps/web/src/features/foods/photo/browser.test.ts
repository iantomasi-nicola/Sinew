import { afterEach, describe, expect, it, vi } from "vitest";
import { mayFetchAhead } from "./browser";

const withNavigator = (estimate: StorageEstimate, saveData = false): void => {
  vi.stubGlobal("navigator", { connection: { saveData }, storage: { estimate: async () => estimate } });
};

afterEach(() => vi.unstubAllGlobals());

describe("photos fetched ahead of time", () => {
  it("only with room on the device and without data saving", async () => {
    withNavigator({ quota: 10_000_000_000, usage: 5_000_000 });
    expect(await mayFetchAhead()).toBe(true);
    withNavigator({ quota: 10_000_000_000, usage: 9_950_000_000 });
    expect(await mayFetchAhead()).toBe(false);
    withNavigator({ quota: 10_000_000_000, usage: 0 }, true);
    expect(await mayFetchAhead()).toBe(false);
  });

  it("a browser that does not tell its room is not a full one", async () => {
    vi.stubGlobal("navigator", {});
    expect(await mayFetchAhead()).toBe(true);
  });
});
