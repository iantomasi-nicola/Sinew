import { compareHlc, encodeHlc } from "./hlc";
import type {
  Key,
  PullRequest,
  PullResponse,
  PushRequest,
  PushResponse,
  PushResult,
  RowVersion,
  StoredRow,
} from "./protocol";

/**
 * Server-side design choices under comparison. `push_records` in Postgres is
 * modelled as a transaction that allocates sequence numbers when it starts and
 * becomes visible to readers only when it commits.
 */
export interface ServerPolicy {
  /**
   * `serialized-per-user`: `push_records` takes a per-user advisory lock, so a
   * user's transactions commit in sequence order. `concurrent`: no lock; a
   * later sequence number can commit before an earlier one.
   */
  readonly commitOrder: "serialized-per-user" | "concurrent";
  /** `hlc`: the higher HLC wins (ADR 0002). `arrival`: the last write processed wins. */
  readonly conflictRule: "hlc" | "arrival";
  /** Stamps further than this ahead of the server clock are rejected. */
  readonly maxFutureSkewMs: number;
}

export interface Transaction {
  readonly id: number;
  readonly request: PushRequest;
  readonly writes: readonly StoredRow[];
  readonly results: readonly PushResult[];
  readonly commitAt: number;
}

export interface CommitOutcome {
  readonly response: PushResponse;
  /** A queued transaction that could start because the lock was released. */
  readonly started: Transaction | null;
}

const versionId = (v: RowVersion): string => `${v.key}@${encodeHlc(v.hlc)}`;

export class Server {
  private readonly committed = new Map<Key, StoredRow>();
  /** Latest version per key including uncommitted writes (what row locks would see). */
  private readonly latest = new Map<Key, StoredRow>();
  private readonly pending = new Map<number, Transaction>();
  private readonly waiting: PushRequest[] = [];
  private readonly history = new Map<string, RowVersion>();
  private readonly received = new Map<string, RowVersion>();
  private readonly acceptedAt = new Map<string, number>();
  private seq = 0;
  private txCounter = 0;

  constructor(private readonly policy: ServerPolicy) {}

  /**
   * Start a `push_records` transaction, or queue it behind the user lock.
   * `delayMs` is how long the transaction takes before it can commit.
   */
  push(request: PushRequest, now: number, delayMs: number): Transaction | null {
    if (this.policy.commitOrder === "serialized-per-user" && this.pending.size > 0) {
      this.waiting.push(request);
      return null;
    }
    return this.begin(request, now, delayMs);
  }

  commit(txId: number, now: number, nextDelayMs: number): CommitOutcome {
    const tx = this.pending.get(txId);
    if (tx === undefined) throw new Error(`unknown transaction ${txId}`);
    this.pending.delete(txId);
    for (const row of tx.writes) {
      const visible = this.committed.get(row.key);
      if (visible === undefined || visible.seq < row.seq) this.committed.set(row.key, row);
    }
    const response: PushResponse = {
      kind: "push-result",
      client: tx.request.client,
      session: tx.request.session,
      results: tx.results,
      serverTime: now,
    };
    const next = this.waiting.shift();
    const started = next === undefined ? null : this.begin(next, now, nextDelayMs);
    return { response, started };
  }

  pull(request: PullRequest, now: number): PullResponse {
    const newer = [...this.committed.values()]
      .filter((row) => row.seq > request.cursor)
      .sort((a, b) => a.seq - b.seq);
    const rows = newer.slice(0, request.limit);
    const last = rows.at(-1);
    return {
      kind: "pull-result",
      client: request.client,
      session: request.session,
      rows,
      nextCursor: last === undefined ? request.cursor : last.seq,
      hasMore: newer.length > rows.length,
      serverTime: now,
    };
  }

  /** Committed state, as a fresh client would read it. */
  snapshot(): ReadonlyMap<Key, StoredRow> {
    return this.committed;
  }

  isIdle(): boolean {
    return this.pending.size === 0 && this.waiting.length === 0;
  }

  /** Every version the server ever accepted for consideration (not rejected-future). */
  receivedVersions(): readonly RowVersion[] {
    return [...this.received.values()];
  }

  /** Superseded or losing versions kept for audit (`record_history`). */
  historyVersions(): ReadonlyMap<string, RowVersion> {
    return this.history;
  }

  /** Server time at which each stored version was accepted. */
  acceptanceTimes(): ReadonlyMap<string, number> {
    return this.acceptedAt;
  }

  private begin(request: PushRequest, now: number, delayMs: number): Transaction {
    const writes: StoredRow[] = [];
    const results: PushResult[] = [];
    let commitAt = now + delayMs;
    for (const row of request.rows) {
      const result = this.decide(row, now);
      results.push(result);
      if (result.status !== "applied") continue;
      const stored: StoredRow = { ...row, seq: ++this.seq };
      writes.push(stored);
      this.latest.set(row.key, stored);
      this.acceptedAt.set(versionId(row), now);
      for (const other of this.pending.values()) {
        // A row lock held by an uncommitted writer delays this commit.
        if (other.writes.some((w) => w.key === row.key)) commitAt = Math.max(commitAt, other.commitAt);
      }
    }
    const tx: Transaction = { id: ++this.txCounter, request, writes, results, commitAt };
    this.pending.set(tx.id, tx);
    return tx;
  }

  private decide(row: RowVersion, now: number): PushResult {
    if (row.hlc.wall > now + this.policy.maxFutureSkewMs) {
      return { key: row.key, hlc: row.hlc, status: "rejected-future" };
    }
    this.received.set(versionId(row), row);
    const current = this.latest.get(row.key);
    if (current !== undefined && compareHlc(current.hlc, row.hlc) === 0) {
      return { key: row.key, hlc: row.hlc, status: "duplicate" };
    }
    const wins =
      current === undefined ||
      this.policy.conflictRule === "arrival" ||
      compareHlc(row.hlc, current.hlc) > 0;
    if (wins) {
      if (current !== undefined) this.history.set(versionId(current), current);
      return { key: row.key, hlc: row.hlc, status: "applied" };
    }
    this.history.set(versionId(row), row);
    return { key: row.key, hlc: row.hlc, status: "superseded", winner: current };
  }
}
