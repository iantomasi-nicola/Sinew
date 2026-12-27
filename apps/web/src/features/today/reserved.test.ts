import { beforeEach, describe, expect, it } from "vitest";
import { rememberRem, reservedRem } from "./reserved";

const KEY = "sinew.today.heights";

describe("the room Today keeps for a part while its data arrives", () => {
  beforeEach(() => localStorage.clear());

  it("is nothing on a first visit (the style sheet knows the empty state)", () => {
    expect(reservedRem("meals")).toBeNull();
  });

  it("is the height the part had last time on this device", () => {
    rememberRem("meals", 26.5);
    expect(reservedRem("meals")).toBe(26.5);
    expect(reservedRem("workout")).toBeNull();
  });

  it("keeps the room of the week card too, so it does not stand 22 rem tall for one line of text", () => {
    expect(reservedRem("week")).toBeNull();
    rememberRem("week", 5.5);
    expect(reservedRem("week")).toBe(5.5);
  });

  it("does not keep a height a part cannot have (hidden, collapsed or broken layout)", () => {
    rememberRem("weight", 0);
    rememberRem("weight", Number.NaN);
    rememberRem("weight", 400);
    expect(reservedRem("weight")).toBeNull();
  });

  it("ignores what storage holds when it is not a table of heights", () => {
    localStorage.setItem(KEY, "{\"meals\":\"tall\"}");
    expect(reservedRem("meals")).toBeNull();
    localStorage.setItem(KEY, "not json");
    expect(reservedRem("meals")).toBeNull();
  });
});
