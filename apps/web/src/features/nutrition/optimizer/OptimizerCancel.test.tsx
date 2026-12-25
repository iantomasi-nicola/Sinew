import { nutritionTargetsToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID } from "@sinew/data";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put } from "../../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";

/* A search that never ends, so the Cancel button is there for as long as the test needs (a real one ends in milliseconds under jsdom). */
const cancelled = vi.fn();
vi.mock("./run", () => ({ runOptimize: () => ({ result: new Promise(() => undefined), cancel: cancelled }), OPTIMIZE_TIMEOUT_MS: 60_000 }));

let test: TestRuntime;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  cancelled.mockClear();
  test = await createTestRuntime();
  await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, nutritionTargetsToData({ limits: { kcal: { min: 1600, max: 2000 }, protein: { min: 100 } }, kcalSource: null }));
});

describe("Meal optimiser: cancel", () => {
  it("pressing cancel stops the worker and goes back to the start, with nothing shown", async () => {
    const user = userEvent.setup({ advanceTimers: () => undefined });
    await open("/meals/optimize?span=week", test);
    await user.click(await screen.findByRole("button", { name: "Cerca proposte" }));
    await user.click(await screen.findByRole("button", { name: "Annulla la ricerca" }));
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: "Cerca proposte" })).toBeTruthy();
    expect(screen.queryByText(/tentativi/)).toBeNull();
  });
});
