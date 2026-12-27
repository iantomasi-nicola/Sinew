import { describe, expect, it } from "vitest";
import { additiveName, additiveNames } from "./quality";

describe("additives of Open Food Facts (SNW-498)", () => {
  it("reads an E number as an E number and a name as words", () => {
    expect(additiveName("en:e330")).toBe("E330");
    expect(additiveName("en:e150d")).toBe("E150D");
    expect(additiveName("en:sorbic-acid")).toBe("sorbic acid");
    expect(additiveName("e415")).toBe("E415");
  });
  it("lists each once and leaves out empty tags", () => {
    expect(additiveNames(["en:e330", "fr:e330", "en:"])).toEqual(["E330"]);
  });
});
