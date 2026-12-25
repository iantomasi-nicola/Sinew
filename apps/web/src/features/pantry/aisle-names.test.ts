import { describe, expect, it } from "vitest";
import { FOODS_MESSAGES } from "../foods/messages";
import { COMMON_MESSAGES } from "./common-messages";
import { PANTRY_MESSAGES } from "./messages";

/*
  «Dispensa» is the screen of the stock. The aisle of the shop with tins and dry goods used to carry the same word, and on the
  shopping list a section of products to buy sat above the row «Already covered by the pantry»: two meanings on one screen.
*/
describe("the words of the aisles", () => {
  for (const locale of ["it", "en"] as const) {
    it(`the pantry aisle is not called like the Pantry screen (${locale})`, () => {
      const screen = PANTRY_MESSAGES[locale]["pantry.title"];
      expect(COMMON_MESSAGES[locale]["aisle.pantry"]).not.toBe(screen);
      expect(FOODS_MESSAGES[locale]["aisle.pantry"]).not.toBe(screen);
      expect(COMMON_MESSAGES[locale]["aisle.pantry"]).toBe(FOODS_MESSAGES[locale]["aisle.pantry"]);
    });
  }
});
