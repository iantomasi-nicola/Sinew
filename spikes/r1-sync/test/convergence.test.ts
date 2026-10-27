import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { violations } from "../src/invariants";
import { EPOCH_MS, keyName, simulate, type Scenario } from "../src/simulation";
import { config, MAX_FUTURE_SKEW_MS, RUNS, scenario } from "./arbitraries";

describe("proposed protocol under a hostile network", () => {
  it("converges, keeps the highest-stamped write, loses no intent and audits every loser", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        expect(violations(simulate(s, config()), MAX_FUTURE_SKEW_MS)).toEqual([]);
      }),
      { numRuns: RUNS },
    );
  }, Math.max(5_000, RUNS));

  it("is deterministic: the same scenario gives the same outcome", () => {
    fc.assert(
      fc.property(scenario, (s) => {
        const a = simulate(s, config());
        const b = simulate(s, config());
        expect([...a.server.snapshot().values()]).toEqual([...b.server.snapshot().values()]);
        expect(a.writes).toEqual(b.writes);
      }),
      { numRuns: 50 },
    );
  });
});

describe("regressions found while building the simulator", () => {
  it("a write whose acknowledgement was lost still loses to the same device's later write after a clock rewind", () => {
    // c0 runs 45 s ahead (inside the 60 s window): its first write is stored,
    // but every reply is dropped. Then its clock jumps 2 h ahead, so the second
    // write is refused as future. Re-stamping must stay above the first write.
    const s: Scenario = {
      seed: 1,
      clientSkewsMs: [45_000, 0],
      commands: [
        { t: "write", client: 0, key: 0, value: 1 },
        { t: "sync", client: 0 },
        { t: "advance", ms: 1 },
        { t: "online", client: 0, online: false },
        { t: "advance", ms: 500 },
        { t: "online", client: 0, online: true },
        { t: "clock-jump", client: 0, deltaMs: 7_200_000 },
        { t: "write", client: 0, key: 0, value: 2 },
      ],
    };
    const outcome = simulate(s, config({ faults: { dropRate: 0, duplicateRate: 0, maxDelayMs: 5, maxCommitDelayMs: 0 } }));
    expect(violations(outcome, MAX_FUTURE_SKEW_MS)).toEqual([]);
    expect(outcome.server.snapshot().get(keyName(0))?.value).toBe(2);
  });

  it("starts the simulated clock at a realistic epoch so negative skews stay valid", () => {
    expect(EPOCH_MS - 3_600_000).toBeGreaterThan(0);
  });
});
