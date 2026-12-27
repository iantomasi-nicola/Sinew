import { describe, expect, it } from "vitest";
import { slotAt } from "./slotAt";

describe("the meal of this hour", () => {
  it.each([[0, "snack"], [4, "breakfast"], [10, "breakfast"], [11, "lunch"], [14, "lunch"], [15, "snack"], [17, "snack"], [18, "dinner"], [23, "dinner"]])("at %i it is %s", (hour, slot) => {
    expect(slotAt(hour)).toBe(slot);
  });
});
