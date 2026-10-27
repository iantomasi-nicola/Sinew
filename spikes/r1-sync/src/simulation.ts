import { Client, type ClientPolicy } from "./client";
import { compareHlc, encodeHlc, type Hlc } from "./hlc";
import { Prng } from "./prng";
import type { Key, RowVersion, ToClient, ToServer } from "./protocol";
import { Server, type ServerPolicy } from "./server";

/** Simulated wall clock starts at a realistic epoch (2027-01-15) so skews stay positive. */
export const EPOCH_MS = 1_800_000_000_000;

export type Command =
  | { readonly t: "write"; readonly client: number; readonly key: number; readonly value: number }
  | { readonly t: "delete"; readonly client: number; readonly key: number }
  | { readonly t: "sync"; readonly client: number }
  | { readonly t: "advance"; readonly ms: number }
  | { readonly t: "online"; readonly client: number; readonly online: boolean }
  | { readonly t: "restart"; readonly client: number }
  | { readonly t: "clock-jump"; readonly client: number; readonly deltaMs: number };

export interface Scenario {
  readonly seed: number;
  /** One entry per device: its clock error against true time. */
  readonly clientSkewsMs: readonly number[];
  readonly commands: readonly Command[];
}

export interface NetworkFaults {
  readonly dropRate: number;
  readonly duplicateRate: number;
  readonly maxDelayMs: number;
  readonly maxCommitDelayMs: number;
}

export interface SimulationConfig {
  readonly server: ServerPolicy;
  readonly client: ClientPolicy;
  readonly faults: NetworkFaults;
  readonly healRounds: number;
}

export interface WriteRecord {
  readonly client: string;
  /** Global issue order. */
  readonly order: number;
  readonly key: Key;
  readonly value: number | null;
  /** Final stamp (after any re-stamping). */
  readonly hlc: Hlc;
}

/** How much of the protocol a run exercised, to judge the strength of a test suite. */
export interface Coverage {
  dropped: number;
  duplicated: number;
  superseded: number;
  rejectedFuture: number;
  restamped: number;
  ignoredStaleReplies: number;
}

export interface Outcome {
  readonly server: Server;
  readonly clients: readonly Client[];
  readonly writes: readonly WriteRecord[];
  /** True if the system reached a fixed point after the network healed. */
  readonly quiescent: boolean;
  readonly coverage: Coverage;
}

type EventBody =
  | { readonly kind: "to-server"; readonly message: ToServer }
  | { readonly kind: "to-client"; readonly message: ToClient }
  | { readonly kind: "commit"; readonly txId: number };

/** `order` breaks ties between events due at the same instant, keeping runs deterministic. */
type Event = EventBody & { readonly at: number; readonly order: number };

export const keyName = (k: number): Key => `records/${k}`;

/**
 * Runs a scenario deterministically: the same scenario and config always
 * produce the same outcome. After the commands, the network heals (no loss,
 * no duplicates, all devices online) and devices sync until nothing changes.
 */
export function simulate(scenario: Scenario, config: SimulationConfig): Outcome {
  const rng = new Prng(scenario.seed);
  const server = new Server(config.server);
  const clients = scenario.clientSkewsMs.map((skew, i) => new Client(`c${i}`, skew, config.client));
  const byId = new Map(clients.map((c) => [c.id, c]));
  const clientOf = (id: string): Client => {
    const c = byId.get(id);
    if (c === undefined) throw new Error(`unknown client ${id}`);
    return c;
  };
  const writes: { client: string; order: number; key: Key; value: number | null; hlc: Hlc }[] = [];
  const queue: Event[] = [];
  let now = EPOCH_MS;
  let order = 0;
  let faults = config.faults;
  const coverage: Coverage = { dropped: 0, duplicated: 0, superseded: 0, rejectedFuture: 0, restamped: 0, ignoredStaleReplies: 0 };

  const schedule = (at: number, body: EventBody): void => {
    const full: Event = { ...body, at, order: order++ };
    let i = queue.length;
    while (i > 0) {
      const prev = queue[i - 1];
      if (prev === undefined || prev.at <= full.at) break;
      i -= 1;
    }
    queue.splice(i, 0, full);
  };

  const send = (message: ToServer | ToClient): void => {
    if (!clientOf(message.client).online || rng.chance(faults.dropRate)) {
      coverage.dropped += 1;
      return;
    }
    const copies = rng.chance(faults.duplicateRate) ? 2 : 1;
    if (copies > 1) coverage.duplicated += 1;
    for (let i = 0; i < copies; i++) {
      const at = now + rng.int(1, faults.maxDelayMs);
      if (message.kind === "push" || message.kind === "pull") schedule(at, { kind: "to-server", message });
      else schedule(at, { kind: "to-client", message });
    }
  };

  const process = (event: Event): void => {
    now = event.at;
    switch (event.kind) {
      case "to-server": {
        const message = event.message;
        if (message.kind === "pull") {
          send(server.pull(message, now));
        } else {
          const tx = server.push(message, now, rng.int(0, faults.maxCommitDelayMs));
          if (tx !== null) schedule(tx.commitAt, { kind: "commit", txId: tx.id });
        }
        break;
      }
      case "commit": {
        const outcome = server.commit(event.txId, now, rng.int(0, faults.maxCommitDelayMs));
        for (const r of outcome.response.results) {
          if (r.status === "superseded") coverage.superseded += 1;
          if (r.status === "rejected-future") coverage.rejectedFuture += 1;
        }
        send(outcome.response);
        if (outcome.started !== null) schedule(outcome.started.commitAt, { kind: "commit", txId: outcome.started.id });
        break;
      }
      case "to-client": {
        const client = clientOf(event.message.client);
        if (!client.online) {
          coverage.dropped += 1;
          break;
        }
        if (!client.isCurrentSession(event.message.session)) coverage.ignoredStaleReplies += 1;
        const reaction = client.receive(event.message, now);
        coverage.restamped += reaction.restamps.length;
        for (const r of reaction.restamps) {
          const w = writes.find((x) => x.client === client.id && x.key === r.key && compareHlc(x.hlc, r.from) === 0);
          if (w !== undefined) w.hlc = r.to;
        }
        reaction.requests.forEach(send);
        break;
      }
    }
  };

  const advanceTo = (target: number): void => {
    for (let next = queue[0]; next !== undefined && next.at <= target; next = queue[0]) {
      queue.shift();
      process(next);
    }
    now = target;
  };

  const drain = (): void => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) process(next);
  };

  const at = (i: number): Client => {
    const c = clients[i % clients.length];
    if (c === undefined) throw new Error("scenario needs at least one client");
    return c;
  };

  for (const command of scenario.commands) {
    switch (command.t) {
      case "write":
      case "delete": {
        const client = at(command.client);
        const value = command.t === "write" ? command.value : null;
        const v = client.write(keyName(command.key), value, now);
        writes.push({ client: client.id, order: writes.length, key: v.key, value: v.value, hlc: v.hlc });
        break;
      }
      case "sync":
        at(command.client).syncRequests().forEach(send);
        break;
      case "advance":
        advanceTo(now + command.ms);
        break;
      case "online":
        at(command.client).online = command.online;
        break;
      case "restart":
        at(command.client).restart();
        break;
      case "clock-jump":
        at(command.client).jumpClock(command.deltaMs);
        break;
    }
  }

  faults = { ...faults, dropRate: 0, duplicateRate: 0 };
  for (const c of clients) c.online = true;
  let quiescent = false;
  let previous = "";
  for (let round = 0; round < config.healRounds && !quiescent; round++) {
    for (const c of clients) c.syncRequests().forEach(send);
    drain();
    const fingerprint = fingerprintOf(server, clients);
    quiescent = fingerprint === previous && clients.every((c) => c.pendingWrites() === 0) && server.isIdle();
    previous = fingerprint;
  }
  return { server, clients, writes, quiescent, coverage };
}

function fingerprintOf(server: Server, clients: readonly Client[]): string {
  const dump = (m: ReadonlyMap<Key, RowVersion>): string =>
    [...m.values()]
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map((v) => `${v.key}=${v.value ?? "∅"}@${encodeHlc(v.hlc)}`)
      .join(",");
  return [dump(server.snapshot()), ...clients.map((c) => dump(c.state()))].join("|");
}
