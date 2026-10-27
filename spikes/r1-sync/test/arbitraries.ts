import fc from "fast-check";
import type { ClientPolicy } from "../src/client";
import type { ServerPolicy } from "../src/server";
import type { Command, NetworkFaults, Scenario, SimulationConfig } from "../src/simulation";

export const MAX_FUTURE_SKEW_MS = 60_000;

/** The protocol proposed for Sinew (ADR 0002 as amended by the spike). */
export const PROPOSED_SERVER: ServerPolicy = {
  commitOrder: "serialized-per-user",
  conflictRule: "hlc",
  maxFutureSkewMs: MAX_FUTURE_SKEW_MS,
};

export const PROPOSED_CLIENT: ClientPolicy = {
  ackRule: "match-hlc",
  // Small pages and batches force paging and partial pushes in short runs.
  pullLimit: 3,
  pushBatch: 3,
  maxFutureSkewMs: MAX_FUTURE_SKEW_MS,
};

export const HOSTILE_NETWORK: NetworkFaults = {
  dropRate: 0.15,
  duplicateRate: 0.15,
  maxDelayMs: 200,
  maxCommitDelayMs: 80,
};

export const config = (overrides: Partial<SimulationConfig> = {}): SimulationConfig => ({
  server: PROPOSED_SERVER,
  client: PROPOSED_CLIENT,
  faults: HOSTILE_NETWORK,
  healRounds: 30,
  ...overrides,
});

const KEYS = 5;
const DEVICES = 4;

const command: fc.Arbitrary<Command> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      t: fc.constant("write" as const),
      client: fc.nat(DEVICES - 1),
      key: fc.nat(KEYS - 1),
      value: fc.nat(99),
    }),
  },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("delete" as const), client: fc.nat(DEVICES - 1), key: fc.nat(KEYS - 1) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("sync" as const), client: fc.nat(DEVICES - 1) }) },
  { weight: 4, arbitrary: fc.record({ t: fc.constant("advance" as const), ms: fc.integer({ min: 1, max: 300 }) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("online" as const), client: fc.nat(DEVICES - 1), online: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant("restart" as const), client: fc.nat(DEVICES - 1) }) },
  {
    weight: 1,
    arbitrary: fc.record({
      t: fc.constant("clock-jump" as const),
      client: fc.nat(DEVICES - 1),
      deltaMs: fc.constantFrom(-3_600_000, -5_000, 5_000, 50_000, 7_200_000),
    }),
  },
);

/** Device clocks: exact, slightly off, just inside the skew window, an hour behind, two hours ahead. */
const skew = fc.constantFrom(0, 2_000, -2_000, 45_000, -3_600_000, 7_200_000);

export const scenario: fc.Arbitrary<Scenario> = fc.record({
  seed: fc.integer(),
  clientSkewsMs: fc.array(skew, { minLength: 2, maxLength: DEVICES }),
  commands: fc.array(command, { minLength: 10, maxLength: 120, size: "large" }),
});

export const RUNS = Number(process.env["SIM_RUNS"] ?? 300);
