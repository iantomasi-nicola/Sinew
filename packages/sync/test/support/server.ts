import type { Json } from "@sinew/data";
import type { RpcReply } from "../../src/transport";
import { WIRE_HLC_PATTERN, type WireRecord } from "../../src/wire";

/**
 * In-memory model of `push_records` / `pull_records` (supabase/migrations),
 * ported from the R1 simulator (spikes/r1-sync/src/server.ts) and speaking the
 * exact JSON of the SQL functions, errors included. A push is a transaction
 * that decides when it takes the per-user lock and becomes visible when it
 * commits; the variants rejected in ADR 0002 are policies, so the suite can
 * prove it tells them apart.
 */
export interface ServerPolicy {
  /** `serialized-per-user`: the advisory lock of `push_records`. `concurrent`: no lock, commits out of sequence order. */
  readonly commitOrder: "serialized-per-user" | "concurrent";
  /** `hlc`: higher stamp wins (ADR 0002). `arrival`: the last write processed wins. */
  readonly conflictRule: "hlc" | "arrival";
  readonly maxFutureSkewMs: number;
}

export const SQL_SERVER: ServerPolicy = { commitOrder: "serialized-per-user", conflictRule: "hlc", maxFutureSkewMs: 60_000 };

export interface StoredRow extends WireRecord {
  readonly seq: number;
}

export interface HistoryRow extends WireRecord {
  readonly reason: "superseded" | "replaced";
}

export interface Transaction<T> {
  readonly id: number;
  readonly token: T;
  readonly writes: readonly StoredRow[];
  readonly results: readonly Json[];
  readonly commitAt: number;
}

const keyOf = (r: { readonly collection: string; readonly id: string }): string => `${r.collection}/${r.id}`;
export const versionId = (r: { readonly collection: string; readonly id: string; readonly hlc: string }): string => `${keyOf(r)}@${r.hlc}`;
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const wire = ({ collection, id, hlc, deleted, data }: WireRecord): WireRecord => ({ collection, id, hlc, deleted, data });

export const invalid = (message: string): RpcReply => ({ ok: false, status: 400, code: "22023", message });

/** The checks `push_records` makes before writing anything; the message of the first failure, or the rows. */
export function validateBatch(batch: unknown): string | WireRecord[] {
  if (!Array.isArray(batch)) return "push_records: batch must be a JSON array";
  if (batch.length > 500) return `push_records: batch has ${batch.length} rows, the limit is 500`;
  const rows: WireRecord[] = [];
  for (const [i, item] of (batch as unknown[]).entries()) {
    const pos = i + 1;
    if (typeof item !== "object" || item === null || Array.isArray(item)) return `push_records: row ${pos}: not an object`;
    const r = item as Record<string, unknown>;
    const c = r["collection"];
    if (typeof c !== "string" || [...c].length < 1 || [...c].length > 64) return `push_records: row ${pos}: collection must be a string of 1-64 characters`;
    const id = r["id"];
    if (typeof id !== "string" || !UUID.test(id)) return `push_records: row ${pos}: id must be a UUID`;
    const hlc = r["hlc"];
    if (typeof hlc !== "string" || !WIRE_HLC_PATTERN.test(hlc)) return `push_records: row ${pos}: hlc must match wall(15):counter(6):node`;
    const deleted = r["deleted"];
    if (typeof deleted !== "boolean") return `push_records: row ${pos}: deleted must be a boolean`;
    const data = (r["data"] ?? null) as Json;
    if (deleted && data !== null) return `push_records: row ${pos}: a deleted record carries no data`;
    if (!deleted && data === null) return `push_records: row ${pos}: data is required unless deleted`;
    rows.push({ collection: c, id: id.toLowerCase(), hlc, deleted, data: deleted ? null : data });
  }
  return rows;
}

export class SimServer<T = null> {
  private readonly committed = new Map<string, StoredRow>();
  /** Latest version per key including uncommitted writes (what row locks would see). */
  private readonly latest = new Map<string, StoredRow>();
  private readonly pending = new Map<number, Transaction<T>>();
  private readonly waiting: { readonly rows: readonly WireRecord[]; readonly token: T }[] = [];
  private readonly history = new Map<string, HistoryRow>();
  private readonly received = new Map<string, WireRecord>();
  private readonly acceptedAt = new Map<string, number>();
  private seq = 0;
  private txCounter = 0;

  constructor(private readonly policy: ServerPolicy = SQL_SERVER) {}

  /**
   * Start a `push_records` transaction, or queue it behind the user lock.
   * `delayMs` is how long it takes before it can commit. A malformed batch
   * fails whole, as the SQL function does.
   */
  push(batch: unknown, token: T, now: number, delayMs: number): { readonly error: RpcReply } | { readonly started: Transaction<T> | null } {
    const rows = validateBatch(batch);
    if (typeof rows === "string") return { error: invalid(rows) };
    if (this.policy.commitOrder === "serialized-per-user" && this.pending.size > 0) {
      this.waiting.push({ rows, token });
      return { started: null };
    }
    return { started: this.begin(rows, token, now, delayMs) };
  }

  /** Commit: rows become visible; the reply carries the server time; a queued push may start. */
  commit(txId: number, now: number, nextDelayMs: number): { readonly tx: Transaction<T>; readonly response: Json; readonly started: Transaction<T> | null } {
    const tx = this.pending.get(txId);
    if (tx === undefined) throw new Error(`unknown transaction ${txId}`);
    this.pending.delete(txId);
    for (const row of tx.writes) {
      const visible = this.committed.get(keyOf(row));
      if (visible === undefined || visible.seq < row.seq) this.committed.set(keyOf(row), row);
    }
    const next = this.waiting.shift();
    const started = next === undefined ? null : this.begin(next.rows, next.token, now, nextDelayMs);
    return { tx, response: { results: tx.results, serverTime: now }, started };
  }

  /** `pull_records(cursor, lim)`. */
  pull(cursor: unknown, lim: unknown, now: number): RpcReply {
    if (typeof cursor !== "number" || !Number.isSafeInteger(cursor) || cursor < 0) return invalid("pull_records: cursor must be >= 0");
    if (typeof lim !== "number" || !Number.isInteger(lim) || lim < 1 || lim > 1000) return invalid("pull_records: lim must be between 1 and 1000");
    const newer = [...this.committed.values()].filter((r) => r.seq > cursor).sort((a, b) => a.seq - b.seq);
    const page = newer.slice(0, lim);
    return {
      ok: true,
      data: {
        rows: page.map((r) => ({ ...wire(r), serverSeq: r.seq })),
        nextCursor: page.at(-1)?.seq ?? cursor,
        hasMore: newer.length > page.length,
        serverTime: now,
      },
    };
  }

  /** Both functions at once over a perfect network: begin and commit immediately. */
  rpc(fn: "push_records" | "pull_records", args: Readonly<Record<string, unknown>>, now: number): RpcReply {
    if (fn === "pull_records") return this.pull(args["cursor"], args["lim"], now);
    const outcome = this.push(args["batch"], null as T, now, 0);
    if ("error" in outcome) return outcome.error;
    if (outcome.started === null) throw new Error("rpc() needs an idle server");
    return { ok: true, data: this.commit(outcome.started.id, now, 0).response };
  }

  /** Committed state, as a fresh client would read it. */
  snapshot(): ReadonlyMap<string, StoredRow> {
    return this.committed;
  }

  isIdle(): boolean {
    return this.pending.size === 0 && this.waiting.length === 0;
  }

  /** Every version the server considered (not refused as from the future). */
  receivedVersions(): readonly WireRecord[] {
    return [...this.received.values()];
  }

  /** `record_history`: losing and replaced versions. */
  historyVersions(): ReadonlyMap<string, HistoryRow> {
    return this.history;
  }

  acceptanceTimes(): ReadonlyMap<string, number> {
    return this.acceptedAt;
  }

  private begin(rows: readonly WireRecord[], token: T, now: number, delayMs: number): Transaction<T> {
    const writes: StoredRow[] = [];
    const results: Json[] = [];
    let commitAt = now + delayMs;
    for (const row of rows) {
      const result = this.decide(row, now);
      results.push(result);
      if ((result as { status: string }).status !== "applied") continue;
      const stored: StoredRow = { ...row, seq: ++this.seq };
      writes.push(stored);
      this.latest.set(keyOf(row), stored);
      this.acceptedAt.set(versionId(row), now);
      for (const other of this.pending.values()) {
        // A row lock held by an uncommitted writer delays this commit.
        if (other.writes.some((w) => keyOf(w) === keyOf(row))) commitAt = Math.max(commitAt, other.commitAt);
      }
    }
    const tx: Transaction<T> = { id: ++this.txCounter, token, writes, results, commitAt };
    this.pending.set(tx.id, tx);
    return tx;
  }

  private decide(row: WireRecord, now: number): Json {
    const head = { collection: row.collection, id: row.id, hlc: row.hlc };
    if (Number(row.hlc.slice(0, 15)) > now + this.policy.maxFutureSkewMs) return { ...head, status: "rejected-future" };
    this.received.set(versionId(row), wire(row));
    const current = this.latest.get(keyOf(row));
    if (current !== undefined && current.hlc === row.hlc) return { ...head, status: "duplicate" };
    // Byte order, as `collate "C"` in SQL.
    const wins = current === undefined || this.policy.conflictRule === "arrival" || row.hlc > current.hlc;
    if (wins) {
      if (current !== undefined) this.history.set(versionId(current), { ...wire(current), reason: "replaced" });
      return { ...head, status: "applied" };
    }
    this.history.set(versionId(row), { ...wire(row), reason: "superseded" });
    return { ...head, status: "superseded", winner: wire(current) };
  }
}
