import { describe, expect, it } from "vitest";
import { proteinReference } from "./nutrition";

describe("proteinReference (SCI-NU-01)", () => {
  it("is 1.6 g/kg with the 1.4-2.0 interval: 72 kg -> 115.2 (100.8-144)", () => {
    const r = proteinReference(72, undefined);
    expect(r?.perDay).toBeCloseTo(115.2, 9);
    expect(r?.low).toBeCloseTo(100.8, 9);
    expect(r?.high).toBeCloseTo(144, 9);
    expect(proteinReference(72, 0)).not.toBeNull();
    expect(proteinReference(72, 300)).not.toBeNull();
  });

  it("shows nothing without a weight, or in a calorie deficit", () => {
    expect(proteinReference(null, undefined)).toBeNull();
    expect(proteinReference(72, -400)).toBeNull();
  });
});
