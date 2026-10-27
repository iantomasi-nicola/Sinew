import { compareHlc, HlcClock, maxHlc, type Hlc } from "./hlc";
import type { Key, PullResponse, PushResponse, RowVersion, ToClient, ToServer } from "./protocol";

export interface ClientPolicy {
  /**
   * `match-hlc`: an acknowledgement clears the outbox entry only if the entry
   * is still the acknowledged version. `key-only`: any acknowledgement for
   * the key clears it, even if a newer local write replaced the entry.
   */
  readonly ackRule: "match-hlc" | "key-only";
  readonly pullLimit: number;
  readonly pushBatch: number;
  /** Protocol constant shared with the server: how far ahead a stamp may be. */
  readonly maxFutureSkewMs: number;
}

/** A pending write that received a new stamp after a future-clock rejection. */
export interface Restamp {
  readonly key: Key;
  readonly from: Hlc;
  readonly to: Hlc;
}

export interface Reaction {
  readonly requests: readonly ToServer[];
  readonly restamps: readonly Restamp[];
}

const NO_REACTION: Reaction = { requests: [], restamps: [] };

export class Client {
  online = true;
  private session = 0;
  private offsetMs = 0;
  private cursor = 0;
  private readonly clock: HlcClock;
  /** Highest stamp the server has confirmed as stored; never rewound below. */
  private floor: Hlc;
  /** Local database: what the UI shows. */
  private readonly store = new Map<Key, RowVersion>();
  /** Local writes not yet confirmed by the server, latest per key. */
  private readonly outbox = new Map<Key, RowVersion>();
  /** Stamps issued by this client whose fate the server may not have reported. */
  private issued: Hlc[] = [];

  constructor(
    readonly id: string,
    private skewMs: number,
    private readonly policy: ClientPolicy,
  ) {
    this.clock = new HlcClock(id);
    this.floor = { wall: 0, counter: 0, node: id };
  }

  /** Record a local write (value `null` deletes). Store and outbox change atomically. */
  write(key: Key, value: number | null, now: number): RowVersion {
    const version: RowVersion = { key, value, hlc: this.clock.tick(this.correctedTime(now)) };
    this.store.set(key, version);
    this.outbox.set(key, version);
    this.issued.push(version.hlc);
    return version;
  }

  syncRequests(): readonly ToServer[] {
    const requests: ToServer[] = [];
    if (this.outbox.size > 0) {
      const rows = [...this.outbox.values()]
        .sort((a, b) => compareHlc(a.hlc, b.hlc))
        .slice(0, this.policy.pushBatch);
      requests.push({ kind: "push", client: this.id, session: this.session, rows });
    }
    requests.push(this.pullRequest());
    return requests;
  }

  isCurrentSession(session: number): boolean {
    return session === this.session;
  }

  receive(message: ToClient, now: number): Reaction {
    if (!this.isCurrentSession(message.session)) return NO_REACTION;
    this.offsetMs = message.serverTime - this.physicalTime(now);
    return message.kind === "push-result" ? this.onPush(message, now) : this.onPull(message, now);
  }

  /** App killed and reopened: in-flight replies are lost, persisted state survives. */
  restart(): void {
    this.session += 1;
  }

  jumpClock(deltaMs: number): void {
    this.skewMs += deltaMs;
  }

  state(): ReadonlyMap<Key, RowVersion> {
    return this.store;
  }

  pendingWrites(): number {
    return this.outbox.size;
  }

  private onPush(message: PushResponse, now: number): Reaction {
    let rejected = false;
    for (const result of message.results) {
      switch (result.status) {
        case "applied":
        case "duplicate":
          this.floor = maxHlc(this.floor, result.hlc);
          this.acknowledge(result.key, result.hlc);
          break;
        case "superseded":
          this.merge(result.winner, now);
          this.acknowledge(result.key, result.hlc);
          break;
        case "rejected-future":
          rejected = true;
          break;
      }
    }
    return { requests: [], restamps: rejected ? this.restampPending(message.serverTime, now) : [] };
  }

  private onPull(message: PullResponse, now: number): Reaction {
    for (const row of message.rows) this.merge({ key: row.key, value: row.value, hlc: row.hlc }, now);
    this.cursor = Math.max(this.cursor, message.nextCursor);
    return { requests: message.hasMore ? [this.pullRequest()] : [], restamps: [] };
  }

  /** Last-writer-wins by HLC; also advances the clock past what was seen. */
  private merge(version: RowVersion, now: number): void {
    this.clock.observe(version.hlc, this.correctedTime(now));
    this.floor = maxHlc(this.floor, version.hlc);
    const local = this.store.get(version.key);
    if (local === undefined || compareHlc(version.hlc, local.hlc) > 0) this.store.set(version.key, version);
  }

  private acknowledge(key: Key, hlc: Hlc): void {
    const pending = this.outbox.get(key);
    if (pending === undefined) return;
    if (this.policy.ackRule === "key-only" || compareHlc(pending.hlc, hlc) === 0) this.outbox.delete(key);
  }

  /**
   * The server refused stamps from the future: rewind the clock and re-stamp,
   * in their original order, the pending writes outside the skew window.
   *
   * A stamp further ahead than `serverTime + maxFutureSkewMs` is certainly
   * rejected (requests time out long before the skew window elapses). Any
   * other stamp may already be stored, even if its acknowledgement was lost:
   * those writes keep their stamp, and the rewind target stays above them,
   * so a re-stamped later write never orders before an earlier one.
   */
  private restampPending(serverTime: number, now: number): Restamp[] {
    const acceptable = serverTime + this.policy.maxFutureSkewMs;
    this.issued = this.issued.filter((h) => h.wall <= acceptable && compareHlc(h, this.floor) > 0);
    const target = this.issued.reduce(maxHlc, maxHlc(this.floor, { wall: serverTime, counter: 0, node: this.id }));
    this.clock.rewindTo(target);
    const pending = [...this.outbox.values()]
      .filter((v) => v.hlc.wall > acceptable)
      .sort((a, b) => compareHlc(a.hlc, b.hlc));
    const restamps: Restamp[] = [];
    for (const old of pending) {
      const fresh: RowVersion = { ...old, hlc: this.clock.tick(this.correctedTime(now)) };
      this.issued.push(fresh.hlc);
      this.outbox.set(old.key, fresh);
      const local = this.store.get(old.key);
      if (local === undefined || compareHlc(local.hlc, old.hlc) === 0 || compareHlc(fresh.hlc, local.hlc) > 0) {
        this.store.set(old.key, fresh);
      }
      restamps.push({ key: old.key, from: old.hlc, to: fresh.hlc });
    }
    return restamps;
  }

  private pullRequest(): ToServer {
    return { kind: "pull", client: this.id, session: this.session, cursor: this.cursor, limit: this.policy.pullLimit };
  }

  private physicalTime(now: number): number {
    return now + this.skewMs;
  }

  private correctedTime(now: number): number {
    return this.physicalTime(now) + this.offsetMs;
  }
}
