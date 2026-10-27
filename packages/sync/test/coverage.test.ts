import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { config, scenario } from "./support/arbitraries";
import { simulate, type Coverage } from "./support/world";

describe("suite strength", () => {
  it("generated scenarios exercise every risky path often", async () => {
    const samples = fc.sample(scenario, { numRuns: 300, seed: 7 });
    const coverages: Coverage[] = [];
    for (const s of samples) coverages.push((await simulate(s, config())).coverage);
    const share = (pick: (c: Coverage) => number): number => coverages.filter((c) => pick(c) > 0).length / coverages.length;
    // The real engine keeps one request in flight per device, so fewer messages
    // than the spike's (which sent push and pull together): lower floors for loss and duplicates.
    expect(share((c) => c.dropped)).toBeGreaterThan(0.85);
    expect(share((c) => c.duplicated)).toBeGreaterThan(0.5);
    expect(share((c) => c.superseded)).toBeGreaterThan(0.5);
    expect(share((c) => c.rejectedFuture)).toBeGreaterThan(0.3);
    expect(share((c) => c.restamped)).toBeGreaterThan(0.3);
    expect(share((c) => c.ignoredStaleReplies)).toBeGreaterThan(0.3);
    expect(share((c) => c.restarts)).toBeGreaterThan(0.5);
  }, 120_000);
});
