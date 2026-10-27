import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { config, MAX_FUTURE_SKEW_MS, scenario } from "./support/arbitraries";
import { violations } from "./support/invariants";
import { SQL_SERVER } from "./support/server";
import { simulate, type WorldConfig } from "./support/world";

/**
 * Each design rejected in ADR 0002 must be falsified by this suite running the
 * real client: a suite that cannot tell a broken protocol from the adopted one
 * proves nothing about the adopted one.
 */
const counterexample = (cfg: WorldConfig) =>
  fc.check(
    fc.asyncProperty(scenario, async (s) => violations(await simulate(s, cfg), MAX_FUTURE_SKEW_MS).length === 0),
    { numRuns: 2_000, seed: 20261027 },
  );

describe("rejected designs are caught", () => {
  it("pull cursor without commit ordering skips rows committed out of sequence order", async () => {
    const out = await counterexample(config({ server: { ...SQL_SERVER, commitOrder: "concurrent" } }));
    expect(out.failed).toBe(true);
  }, 120_000);

  it("last-arrival-wins instead of HLC loses the newest write", async () => {
    const out = await counterexample(config({ server: { ...SQL_SERVER, conflictRule: "arrival" } }));
    expect(out.failed).toBe(true);
  }, 120_000);

  it("clearing the outbox by key alone drops a newer local write", async () => {
    const out = await counterexample(config({ ackRule: "key-only" }));
    expect(out.failed).toBe(true);
  }, 120_000);
});
