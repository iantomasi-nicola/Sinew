import { createMemoryStore, putRecord, removeRecord, type Json, type LocalStore, type StoredRecord } from "@sinew/data";
import { SyncEngine, type SyncPolicy } from "../../src/engine";
import { openSyncedData, type Restamp, type SyncedData } from "../../src/local";
import type { Deadline, SyncTiming } from "../../src/timing";
import { createRpcTransport, type RpcReply } from "../../src/transport";
import { Prng } from "./prng";
import { SimServer, type ServerPolicy } from "./server";

/**
 * Deterministic world for the real client: devices running `SyncEngine` over
 * a real `LocalStore`, a faulty network and `SimServer`, all on virtual time.
 * Async work is driven so that an event fires only once every device is
 * waiting on the world (a request, a deadline or a backoff): the same scenario
 * always gives the same run, on the memory store and on IndexedDB alike.
 */

/** Simulated wall clock starts at a realistic epoch (2027-01-15) so negative skews stay valid. */
export const EPOCH_MS = 1_800_000_000_000;
export const COLLECTION = "records";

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

export interface WorldConfig {
  readonly server: ServerPolicy;
  readonly faults: NetworkFaults;
  readonly policy: Partial<SyncPolicy>;
  /** `key-only` wraps the store so an ack removes the entry whatever its stamp (the variant ADR 0002 rejects). */
  readonly ackRule: "match-hlc" | "key-only";
  readonly healRounds: number;
  readonly openStore: (name: string) => Promise<LocalStore>;
}

export interface WriteRecord {
  readonly client: string;
  /** Global issue order. */
  readonly order: number;
  readonly collection: string;
  readonly id: string;
  readonly data: Json;
  readonly deleted: boolean;
  /** Final stamp, after any re-stamping. */
  hlc: string;
}

/** How much of the protocol a run exercised, to judge the strength of the suite. */
export interface Coverage {
  dropped: number;
  duplicated: number;
  superseded: number;
  rejectedFuture: number;
  restamped: number;
  ignoredStaleReplies: number;
  restarts: number;
}

export interface DeviceState {
  readonly id: string;
  readonly records: readonly StoredRecord[];
  readonly outbox: readonly StoredRecord[];
  readonly quarantined: number;
  readonly restorePoints: number;
}

export interface Outcome {
  readonly server: SimServer<Token>;
  readonly devices: readonly DeviceState[];
  readonly writes: readonly WriteRecord[];
  readonly quiescent: boolean;
  readonly coverage: Coverage;
  /** Things that must never happen on the client: a refused local write, an unsendable row. */
  readonly anomalies: readonly string[];
}

export interface Token {
  readonly device: Device;
  readonly respond: ((reply: RpcReply) => void) | null;
}

export const uuidOf = (key: number): string => `00000000-0000-4000-8000-${key.toString(16).padStart(12, "0")}`;

const macrotask = (): Promise<void> =>
  new Promise((resolve) => (globalThis as unknown as { setImmediate(callback: () => void): void }).setImmediate(resolve));

interface Event {
  readonly at: number;
  readonly order: number;
  readonly fire: () => void;
}

/** `parked`: how many waits on the world the engine is in (0 or 1; it awaits one at a time). */
class WorldTiming implements SyncTiming {
  parked = 0;

  constructor(private readonly world: World) {}

  sleep(ms: number): Promise<void> {
    this.parked += 1;
    return new Promise((resolve) =>
      this.world.schedule(this.world.now + ms, () => {
        this.parked -= 1;
        resolve();
      }),
    );
  }

  withDeadline<T>(work: Promise<T>, ms: number): Promise<Deadline<T>> {
    this.parked += 1;
    return new Promise((resolve) => {
      let settled = false;
      const settle = (outcome: Deadline<T>): boolean => {
        if (settled) return false;
        settled = true;
        this.parked -= 1;
        resolve(outcome);
        return true;
      };
      this.world.schedule(this.world.now + ms, () => settle({ done: false }));
      void work.then((value) => {
        if (!settle({ done: true, value })) this.world.coverage.ignoredStaleReplies += 1;
      });
    });
  }

  random(): number {
    return this.world.rng.next();
  }
}

class Device {
  online = true;
  local!: SyncedData;
  engine!: SyncEngine;
  private timing!: WorldTiming;
  private run: Promise<void> | null = null;

  constructor(
    readonly id: string,
    public skewMs: number,
    readonly store: LocalStore,
    private readonly world: World,
  ) {}

  /** App start: a fresh engine and clock over the persisted store; the previous engine stops for good. */
  async boot(): Promise<void> {
    this.engine?.dispose();
    this.run = null;
    this.local = await openSyncedData({
      store: this.store,
      node: this.id,
      now: () => this.world.now + this.skewMs,
      newId: () => this.world.newId(),
      randomBytes: (length) => new Uint8Array(length),
    });
    this.timing = new WorldTiming(this.world);
    const synced = this.local.store;
    const observed: SyncedData = {
      ...this.local,
      store: {
        ...synced,
        restampFuture: async (serverTime, skew) => {
          const restamps = await synced.restampFuture(serverTime, skew);
          this.world.onRestamp(this.id, restamps);
          return restamps;
        },
      },
    };
    const transport = createRpcTransport((fn, args) => this.world.request(this, fn, args));
    this.engine = new SyncEngine(observed, transport, this.timing, this.world.config.policy);
  }

  startSync(): void {
    if (this.run !== null) return;
    const engine = this.engine;
    this.run = engine.sync().then((result) => {
      if (result.ok && result.value.unsendable.length > 0) this.world.anomalies.push(`${this.id}: unsendable ${JSON.stringify(result.value.unsendable)}`);
      if (this.engine === engine) this.run = null;
    });
  }

  /** Nothing to do until the world fires an event. */
  quiet(): boolean {
    return this.run === null || this.timing.parked > 0;
  }

  async state(): Promise<DeviceState> {
    return {
      id: this.id,
      records: await this.store.allRecords(),
      outbox: await this.store.outbox(),
      quarantined: (await this.store.listQuarantine()).length,
      restorePoints: (await this.store.listRestorePoints()).length,
    };
  }
}

/** The variant ADR 0002 rejects: an acknowledgement clears the outbox entry for the key, whatever its stamp. */
function ackByKeyOnly(store: LocalStore): LocalStore {
  return {
    ...store,
    async markAcknowledged(key, _hlc) {
      const pending = (await store.outbox()).find((r) => r.collection === key.collection && r.id === key.id);
      return pending === undefined ? false : store.markAcknowledged(key, pending.hlc);
    },
  };
}

class World {
  now = EPOCH_MS;
  readonly rng: Prng;
  readonly server: SimServer<Token>;
  readonly coverage: Coverage = { dropped: 0, duplicated: 0, superseded: 0, rejectedFuture: 0, restamped: 0, ignoredStaleReplies: 0, restarts: 0 };
  readonly anomalies: string[] = [];
  readonly writes: WriteRecord[] = [];
  devices: Device[] = [];
  faults: NetworkFaults;
  private readonly queue: Event[] = [];
  private order = 0;
  private ids = 0;

  constructor(
    seed: number,
    readonly config: WorldConfig,
  ) {
    this.rng = new Prng(seed);
    this.server = new SimServer<Token>(config.server);
    this.faults = config.faults;
  }

  newId(): string {
    return `10000000-0000-4000-8000-${(this.ids++).toString(16).padStart(12, "0")}`;
  }

  schedule(at: number, fire: () => void): void {
    const event: Event = { at, order: this.order++, fire };
    let i = this.queue.length;
    while (i > 0 && (this.queue[i - 1]?.at ?? 0) > at) i -= 1;
    this.queue.splice(i, 0, event);
  }

  onRestamp(client: string, restamps: readonly Restamp[]): void {
    this.coverage.restamped += restamps.length;
    for (const r of restamps) {
      const write = this.writes.find((w) => w.client === client && w.collection === r.collection && w.id === r.id && w.hlc === r.from);
      if (write !== undefined) write.hlc = r.to;
    }
  }

  /** One RPC over the faulty network. A lost request or reply never answers: the engine's deadline fires. */
  request(device: Device, fn: "push_records" | "pull_records", args: Readonly<Record<string, unknown>>): Promise<RpcReply> {
    const payload = structuredClone(args);
    return new Promise((resolve) => {
      if (!device.online || this.rng.chance(this.faults.dropRate)) {
        this.coverage.dropped += 1;
        return;
      }
      const copies = this.rng.chance(this.faults.duplicateRate) ? 2 : 1;
      if (copies > 1) this.coverage.duplicated += 1;
      for (let copy = 0; copy < copies; copy++) {
        // A duplicate's reply has no caller left: it is lost, like a reply to a request that already timed out.
        const token: Token = { device, respond: copy === 0 ? resolve : null };
        this.schedule(this.now + this.rng.int(1, this.faults.maxDelayMs), () => this.atServer(fn, payload, token));
      }
    });
  }

  private atServer(fn: "push_records" | "pull_records", args: Readonly<Record<string, unknown>>, token: Token): void {
    if (fn === "pull_records") {
      this.reply(token, this.server.pull(args["cursor"], args["lim"], this.now));
      return;
    }
    const outcome = this.server.push(args["batch"], token, this.now, this.rng.int(0, this.faults.maxCommitDelayMs));
    if ("error" in outcome) this.reply(token, outcome.error);
    else if (outcome.started !== null) this.scheduleCommit(outcome.started.id, outcome.started.commitAt);
  }

  private scheduleCommit(txId: number, at: number): void {
    this.schedule(at, () => {
      const done = this.server.commit(txId, this.now, this.rng.int(0, this.faults.maxCommitDelayMs));
      for (const r of done.tx.results as readonly { status: string }[]) {
        if (r.status === "superseded") this.coverage.superseded += 1;
        if (r.status === "rejected-future") this.coverage.rejectedFuture += 1;
      }
      this.reply(done.tx.token, { ok: true, data: done.response });
      if (done.started !== null) this.scheduleCommit(done.started.id, done.started.commitAt);
    });
  }

  private reply({ device, respond }: Token, reply: RpcReply): void {
    if (respond === null) return;
    if (!device.online || this.rng.chance(this.faults.dropRate)) {
      this.coverage.dropped += 1;
      return;
    }
    this.schedule(this.now + this.rng.int(1, this.faults.maxDelayMs), () => {
      if (device.online) respond(structuredClone(reply));
      else this.coverage.dropped += 1;
    });
  }

  /** Let every device run until it waits on the world again. */
  async settle(): Promise<void> {
    for (let turns = 0; ; turns++) {
      await macrotask();
      if (this.devices.every((d) => d.quiet())) return;
      if (turns > 100_000) throw new Error("a device never reached a wait");
    }
  }

  async step(): Promise<boolean> {
    const event = this.queue.shift();
    if (event === undefined) return false;
    this.now = Math.max(this.now, event.at);
    event.fire();
    await this.settle();
    return true;
  }

  async advanceTo(target: number): Promise<void> {
    while ((this.queue[0]?.at ?? Infinity) <= target) await this.step();
    this.now = target;
  }

  async drain(): Promise<void> {
    while (await this.step());
  }
}

export async function simulate(scenario: Scenario, config: WorldConfig): Promise<Outcome> {
  const world = new World(scenario.seed, config);
  for (const [i, skew] of scenario.clientSkewsMs.entries()) {
    const raw = await config.openStore(`sim-${scenario.seed}-${i}`);
    world.devices.push(new Device(`c${i}`, skew, config.ackRule === "key-only" ? ackByKeyOnly(raw) : raw, world));
  }
  for (const device of world.devices) await device.boot();
  const at = (i: number): Device => {
    const device = world.devices[i % world.devices.length];
    if (device === undefined) throw new Error("a scenario needs at least one device");
    return device;
  };

  for (const command of scenario.commands) {
    switch (command.t) {
      case "write":
      case "delete": {
        const device = at(command.client);
        const key = { collection: COLLECTION, id: uuidOf(command.key) };
        const result = command.t === "write" ? await putRecord(device.local.ctx, key, { v: command.value }) : await removeRecord(device.local.ctx, key);
        if (result.ok) {
          const { data, deleted, hlc } = result.value;
          world.writes.push({ client: device.id, order: world.writes.length, ...key, data, deleted, hlc });
        } else if (result.error.code !== "not-found") {
          world.anomalies.push(`${device.id}: local write refused (${result.error.code})`);
        }
        break;
      }
      case "sync":
        at(command.client).startSync();
        await world.settle();
        break;
      case "advance":
        await world.advanceTo(world.now + command.ms);
        break;
      case "online":
        at(command.client).online = command.online;
        break;
      case "restart":
        world.coverage.restarts += 1;
        await at(command.client).boot();
        break;
      case "clock-jump":
        at(command.client).skewMs += command.deltaMs;
        break;
    }
  }

  // The network heals: no loss, no duplicates, everyone online; devices sync until nothing changes.
  world.faults = { ...world.faults, dropRate: 0, duplicateRate: 0 };
  for (const device of world.devices) device.online = true;
  let quiescent = false;
  let previous = "";
  let states: DeviceState[] = [];
  for (let round = 0; round < config.healRounds && !quiescent; round++) {
    // One device at a time: devices draw from the shared PRNG, so their start order must not depend on storage timing.
    for (const device of world.devices) {
      device.startSync();
      await world.settle();
    }
    await world.drain();
    states = await Promise.all(world.devices.map((d) => d.state()));
    const fingerprint = fingerprintOf(world.server, states);
    quiescent = fingerprint === previous && states.every((s) => s.outbox.length === 0) && world.server.isIdle();
    previous = fingerprint;
  }
  return { server: world.server, devices: states, writes: world.writes, quiescent, coverage: world.coverage, anomalies: world.anomalies };
}

const show = (r: { readonly hlc: string; readonly deleted: boolean; readonly data: Json }): string => `${r.deleted ? "∅" : JSON.stringify(r.data)}@${r.hlc}`;

function fingerprintOf(server: SimServer<Token>, devices: readonly DeviceState[]): string {
  const rows = [...server.snapshot().entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, r]) => `${k}=${show(r)}`);
  return [rows.join(","), ...devices.map((d) => d.records.map((r) => `${r.collection}/${r.id}=${show(r)}`).join(","))].join("|");
}

export const memoryStore = (): Promise<LocalStore> => Promise.resolve(createMemoryStore());
