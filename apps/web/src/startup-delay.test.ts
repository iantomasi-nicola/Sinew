import { describe, expect, it, vi } from "vitest";
import { startLater } from "./startup-delay";

describe("a part of the app that starts after the first screen", () => {
  it("runs once its chunk has arrived", async () => {
    const run = vi.fn();
    await startLater(() => Promise.resolve({ go: run }), (part) => part.go());
    expect(run).toHaveBeenCalledOnce();
  });

  it("never leaves an unhandled rejection when the chunk cannot be downloaded (network gone, new deploy)", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const run = vi.fn();
    await startLater(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module")), run);
    await new Promise((resolve) => setTimeout(resolve, 10));
    process.off("unhandledRejection", unhandled);
    expect(run).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("also contains a start-up that throws", async () => {
    await expect(startLater(() => Promise.resolve({}), () => { throw new Error("boom"); })).resolves.toBeUndefined();
  });
});
