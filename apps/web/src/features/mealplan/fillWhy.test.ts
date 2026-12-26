import { FILL_SHORT_TOLERANCE } from "@sinew/domain";
import { describe, expect, it } from "vitest";
import { fill } from "../pantry/format";
import { MEALPLAN_MESSAGES } from "./messages";

describe("the tolerance under the goal is declared in the «why not at the limit» sheet", () => {
  it("names the real tolerance of the domain, in both languages", () => {
    const pct = String(Math.round(FILL_SHORT_TOLERANCE * 100));
    for (const lang of ["it", "en"] as const) {
      const lead = fill(MEALPLAN_MESSAGES[lang]["fill.whyLead"], { pct });
      expect(lead).toContain(`${pct} %`);
    }
  });
});
