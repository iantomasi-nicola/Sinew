import { describe, expect, it } from "vitest";
import { config, MAX_FUTURE_SKEW_MS, PERFECT_NETWORK } from "./support/arbitraries";
import { violations } from "./support/invariants";
import { COLLECTION, simulate, uuidOf, type Scenario } from "./support/world";

const key0 = `${COLLECTION}/${uuidOf(0)}`;

describe("regressions", () => {
  it("a write whose acknowledgement was lost still loses to the same device's later write after a clock rewind", async () => {
    // From the R1 spike. c0 runs 45 s ahead (inside the window): its first write
    // is stored, but the reply is lost. Then its clock jumps 2 h ahead, so the
    // second write is refused as future. Re-stamping must stay above the first.
    const s: Scenario = {
      seed: 1,
      clientSkewsMs: [45_000, 0],
      commands: [
        { t: "write", client: 0, key: 0, value: 1 },
        { t: "sync", client: 0 },
        { t: "advance", ms: 6 },
        { t: "online", client: 0, online: false },
        { t: "advance", ms: 500 },
        { t: "online", client: 0, online: true },
        { t: "clock-jump", client: 0, deltaMs: 7_200_000 },
        { t: "write", client: 0, key: 0, value: 2 },
      ],
    };
    const outcome = await simulate(s, config({ faults: PERFECT_NETWORK }));
    expect(violations(outcome, MAX_FUTURE_SKEW_MS)).toEqual([]);
    expect(outcome.server.snapshot().get(key0)?.data).toEqual({ v: 2 });
  });

  it("after an app restart the rewind stays above the stamps the previous process may have stored", async () => {
    // Found by this suite on the real client (not reachable in the spike, whose
    // restart kept memory): the stamps issued before a restart are not known
    // one by one, so the rewind must be bounded by the archive maximum taken at
    // start, capped at the window. Without it c1's later writes were stamped
    // below its earlier, already stored, write (P4).
    const s: Scenario = {
      seed: -1973187229,
      clientSkewsMs: [7_200_000, 0],
      commands: [
        { t: "clock-jump", client: 1, deltaMs: 5_000 },
        { t: "write", client: 3, key: 0, value: 0 },
        { t: "sync", client: 3 },
        { t: "clock-jump", client: 1, deltaMs: 7_200_000 },
        { t: "restart", client: 1 },
        { t: "sync", client: 0 },
        { t: "advance", ms: 1 },
        { t: "sync", client: 0 },
        { t: "write", client: 0, key: 0, value: 0 },
        { t: "advance", ms: 1 },
        { t: "write", client: 0, key: 0, value: 0 },
        { t: "write", client: 0, key: 0, value: 0 },
        { t: "write", client: 0, key: 0, value: 0 },
        { t: "delete", client: 0, key: 0 },
        { t: "write", client: 3, key: 0, value: 0 },
      ],
    };
    const outcome = await simulate(s, config());
    expect(violations(outcome, MAX_FUTURE_SKEW_MS)).toEqual([]);
    expect(outcome.coverage.restamped).toBeGreaterThan(0);
  });

  it("a device two hours ahead converges after its first contact and leaves no restore point behind", async () => {
    const s: Scenario = {
      seed: 3,
      clientSkewsMs: [7_200_000, 0],
      commands: [
        { t: "write", client: 0, key: 0, value: 1 },
        { t: "write", client: 0, key: 1, value: 2 },
        { t: "write", client: 1, key: 0, value: 3 },
        { t: "sync", client: 1 },
        { t: "advance", ms: 50 },
        { t: "sync", client: 0 },
        { t: "advance", ms: 50 },
      ],
    };
    const outcome = await simulate(s, config({ faults: PERFECT_NETWORK }));
    expect(violations(outcome, MAX_FUTURE_SKEW_MS)).toEqual([]);
    expect(outcome.coverage.restamped).toBe(2);
    // Re-stamped near server time, c0's later write now beats c1's.
    expect(outcome.server.snapshot().get(key0)?.data).toEqual({ v: 1 });
  });
});
