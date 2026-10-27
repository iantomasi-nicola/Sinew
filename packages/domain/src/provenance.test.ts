import { describe, expect, it } from "vitest";
import { isProvenance } from "./provenance";

describe("isProvenance", () => {
  it("accepts the three kinds and rejects everything else", () => {
    for (const ok of ["measured", "derived", "estimated"]) expect(isProvenance(ok)).toBe(true);
    for (const bad of ["Measured", "", null, undefined, 0, {}]) expect(isProvenance(bad)).toBe(false);
  });
});
