import fc from "fast-check";
import type { SyncPolicy } from "../../src/engine";
import { SQL_SERVER } from "./server";
import { memoryStore, type Command, type NetworkFaults, type Scenario, type WorldConfig } from "./world";

export const MAX_FUTURE_SKEW_MS = SQL_SERVER.maxFutureSkewMs;

/** The client as shipped, with small pages and batches so short runs page and split pushes. */
export const TEST_POLICY: Partial<SyncPolicy> = {
  pushBatch: 3,
  pullLimit: 3,
  // Shorter than the slowest round trip (2 × 200 ms + commit and lock waits): some replies arrive after the deadline.
  requestTimeoutMs: 350,
  maxAttempts: 3,
  baseDelayMs: 50,
  maxDelayMs: 400,
};

export const HOSTILE_NETWORK: NetworkFaults = { dropRate: 0.15, duplicateRate: 0.15, maxDelayMs: 200, maxCommitDelayMs: 80 };
export const PERFECT_NETWORK: NetworkFaults = { dropRate: 0, duplicateRate: 0, maxDelayMs: 5, maxCommitDelayMs: 0 };

export const config = (overrides: Partial<WorldConfig> = {}): WorldConfig => ({
  server: SQL_SERVER,
  faults: HOSTILE_NETWORK,
  policy: TEST_POLICY,
  ackRule: "match-hlc",
  healRounds: 30,
  openStore: memoryStore,
  ...overrides,
});

const KEYS = 5;
const DEVICES = 4;

const command: fc.Arbitrary<Command> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ t: fc.constant("write" as const), client: fc.nat(DEVICES - 1), key: fc.nat(KEYS - 1), value: fc.nat(99) }) },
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

/** `SIM_RUNS=50000 pnpm --filter @sinew/sync test` for the long run. */
export const RUNS = Number((globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env["SIM_RUNS"] ?? 200);
