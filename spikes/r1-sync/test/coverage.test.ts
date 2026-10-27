import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { simulate, type Coverage } from "../src/simulation";
import { config, scenario } from "./arbitraries";

describe("suite strength", () => {
  it("generated scenarios exercise every risky path often", () => {
    const samples = fc.sample(scenario, { numRuns: 1_000, seed: 7 });
    const share = (pick: (c: Coverage) => number): number =>
      samples.filter((s) => pick(simulate(s, config()).coverage) > 0).length / samples.length;
    expect(share((c) => c.dropped)).toBeGreaterThan(0.9);
    expect(share((c) => c.duplicated)).toBeGreaterThan(0.7);
    expect(share((c) => c.superseded)).toBeGreaterThan(0.5);
    expect(share((c) => c.rejectedFuture)).toBeGreaterThan(0.3);
    expect(share((c) => c.restamped)).toBeGreaterThan(0.3);
    expect(share((c) => c.ignoredStaleReplies)).toBeGreaterThan(0.3);
  }, 30_000);
});
