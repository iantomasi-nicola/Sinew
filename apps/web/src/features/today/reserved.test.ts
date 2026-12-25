import { beforeEach, describe, expect, it } from "vitest";
import { FALLBACK_REM, rememberRem, reservedRem } from "./reserved";

const KEY = "sinew.today.heights";

describe("the room Today keeps for a part while its data arrives", () => {
  beforeEach(() => localStorage.clear());

  it("is the height of the empty state on a first visit", () => {
    expect(reservedRem("meals")).toBe(FALLBACK_REM.meals);
  });

  it("is the height the part had last time on this device", () => {
    rememberRem("meals", 26.5);
    expect(reservedRem("meals")).toBe(26.5);
    expect(reservedRem("workout")).toBe(FALLBACK_REM.workout);
  });

  it("does not keep a height a part cannot have (hidden, collapsed or broken layout)", () => {
    rememberRem("weight", 0);
    rememberRem("weight", Number.NaN);
    rememberRem("weight", 400);
    expect(reservedRem("weight")).toBe(FALLBACK_REM.weight);
  });

  it("ignores what storage holds when it is not a table of heights", () => {
    localStorage.setItem(KEY, "{\"meals\":\"tall\"}");
    expect(reservedRem("meals")).toBe(FALLBACK_REM.meals);
    localStorage.setItem(KEY, "not json");
    expect(reservedRem("meals")).toBe(FALLBACK_REM.meals);
  });
});
