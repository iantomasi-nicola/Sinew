import { describe, expect, it } from "vitest";
import { slotAt, slotsNear } from "./slotAt";

describe("the meal of this hour", () => {
  it.each([[0, "snack"], [4, "breakfast"], [10, "breakfast"], [11, "lunch"], [14, "lunch"], [15, "snack"], [17, "snack"], [18, "dinner"], [23, "dinner"]])("at %i it is %s", (hour, slot) => {
    expect(slotAt(hour)).toBe(slot);
  });
});

describe("the meals an hour touches (±90 minutes)", () => {
  const at = (h: number, m = 0): number => h * 60 + m;
  it("is one meal in the middle of it, and two near the edge of another", () => {
    expect(slotsNear(at(8))).toEqual(["breakfast"]);
    expect(slotsNear(at(12, 30))).toEqual(["lunch"]);
    expect(slotsNear(at(10, 30))).toEqual(["breakfast", "lunch"]);
    expect(slotsNear(at(16))).toEqual(["lunch", "snack"]);
  });
  it("wraps around midnight", () => {
    expect(slotsNear(at(23, 30))).toEqual(["dinner", "snack"]);
    expect(slotsNear(at(0, 10))).toEqual(["dinner", "snack"]);
  });
});
