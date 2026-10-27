import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { violations } from "../src/invariants";
import { simulate, type SimulationConfig } from "../src/simulation";
import { config, MAX_FUTURE_SKEW_MS, PROPOSED_CLIENT, PROPOSED_SERVER, scenario } from "./arbitraries";

/**
 * Each design rejected in the spike must be falsified by the simulator:
 * a simulator that cannot tell a broken protocol from the proposed one
 * proves nothing about the proposed one.
 */
const counterexample = (cfg: SimulationConfig) =>
  fc.check(
    fc.property(scenario, (s) => violations(simulate(s, cfg), MAX_FUTURE_SKEW_MS).length === 0),
    { numRuns: 3_000, seed: 20261027 },
  );

describe("rejected designs are caught", () => {
  it("pull cursor without commit ordering skips rows committed out of sequence order", () => {
    const out = counterexample(config({ server: { ...PROPOSED_SERVER, commitOrder: "concurrent" } }));
    expect(out.failed).toBe(true);
  });

  it("last-arrival-wins instead of HLC loses the newest write", () => {
    const out = counterexample(config({ server: { ...PROPOSED_SERVER, conflictRule: "arrival" } }));
    expect(out.failed).toBe(true);
  });

  it("clearing the outbox by key alone drops a newer local write", () => {
    const out = counterexample(config({ client: { ...PROPOSED_CLIENT, ackRule: "key-only" } }));
    expect(out.failed).toBe(true);
  });
});
