import { describe, expect, it } from "vitest";
import { Client } from "../src/client";
import { compareHlc } from "../src/hlc";
import { EPOCH_MS } from "../src/simulation";
import { PROPOSED_CLIENT } from "./arbitraries";

describe("client re-stamping after a future-clock rejection", () => {
  it("stays above a possibly stored write whose acknowledgement was lost", () => {
    const now = EPOCH_MS;
    const client = new Client("c0", 45_000, PROPOSED_CLIENT);
    const first = client.write("records/0", 1, now);
    // The push of `first` reached the server, but its reply was lost.
    client.jumpClock(7_200_000);
    const second = client.write("records/0", 2, now + 1_000);
    const reaction = client.receive(
      {
        kind: "push-result",
        client: "c0",
        session: 0,
        results: [{ key: "records/0", hlc: second.hlc, status: "rejected-future" }],
        serverTime: now + 1_000,
      },
      now + 1_000,
    );
    const restamp = reaction.restamps[0];
    expect(restamp?.from).toEqual(second.hlc);
    expect(restamp !== undefined && compareHlc(restamp.to, first.hlc)).toBeGreaterThan(0);
    expect(restamp !== undefined && restamp.to.wall).toBeLessThanOrEqual(now + 1_000 + PROPOSED_CLIENT.maxFutureSkewMs);
  });

  it("re-stamps only writes outside the skew window, keeping the device's write order", () => {
    // Found by the simulator: re-stamping every pending write moved an
    // acceptable (possibly already stored) write after later writes.
    const now = EPOCH_MS;
    const client = new Client("c0", 0, PROPOSED_CLIENT);
    const acceptable = client.write("records/0", 1, now);
    client.jumpClock(7_200_000);
    const future = client.write("records/1", 2, now + 10);
    const reaction = client.receive(
      {
        kind: "push-result",
        client: "c0",
        session: 0,
        results: [{ key: future.key, hlc: future.hlc, status: "rejected-future" }],
        serverTime: now + 10,
      },
      now + 10,
    );
    expect(reaction.restamps.map((r) => r.key)).toEqual(["records/1"]);
    const moved = reaction.restamps[0];
    expect(moved !== undefined && compareHlc(moved.to, acceptable.hlc)).toBeGreaterThan(0);
  });

  it("ignores replies addressed to a previous session", () => {
    const client = new Client("c0", 0, PROPOSED_CLIENT);
    const v = client.write("records/0", 1, EPOCH_MS);
    client.restart();
    client.receive(
      { kind: "push-result", client: "c0", session: 0, results: [{ key: v.key, hlc: v.hlc, status: "applied" }], serverTime: EPOCH_MS },
      EPOCH_MS,
    );
    expect(client.pendingWrites()).toBe(1);
  });
});
