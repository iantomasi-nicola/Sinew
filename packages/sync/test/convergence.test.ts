import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { config, MAX_FUTURE_SKEW_MS, RUNS, scenario } from "./support/arbitraries";
import { violations } from "./support/invariants";
import { simulate } from "./support/world";

describe("the real client under a hostile network (memory store)", () => {
  it("converges, keeps the highest-stamped write, loses no intent and audits every loser", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        expect(violations(await simulate(s, config()), MAX_FUTURE_SKEW_MS)).toEqual([]);
      }),
      { numRuns: RUNS },
    );
  }, Math.max(60_000, RUNS * 200));

  it("is deterministic: the same scenario gives the same outcome", async () => {
    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const a = await simulate(s, config());
        const b = await simulate(s, config());
        expect([...a.server.snapshot().values()]).toEqual([...b.server.snapshot().values()]);
        expect(a.writes).toEqual(b.writes);
        expect(a.coverage).toEqual(b.coverage);
      }),
      { numRuns: 30 },
    );
  }, 60_000);
});
