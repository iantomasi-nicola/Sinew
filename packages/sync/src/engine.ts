import { ingestRemote, type StoredRecord } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";
import type { Restamp, SyncedData } from "./local";
import { backoffDelay, type RetryPolicy, type SyncTiming } from "./timing";
import type { SyncTransport, TransportError } from "./transport";
import { MAX_FUTURE_SKEW_MS, MAX_PULL_LIMIT, MAX_PUSH_BATCH, toWire, WIRE_HLC_PATTERN, WireRecordSchema, type WireRecord } from "./wire";

export interface SyncPolicy extends RetryPolicy {
  /** Rows per push, at most the server limit. */
  readonly pushBatch: number;
  /** Rows per pull page, at most the server limit. */
  readonly pullLimit: number;
  /** A call with no answer after this long counts as a network failure. */
  readonly requestTimeoutMs: number;
  /** Must equal the server's window (60 s, `push_records`). */
  readonly maxFutureSkewMs: number;
}

export const DEFAULT_SYNC_POLICY: SyncPolicy = {
  pushBatch: MAX_PUSH_BATCH,
  pullLimit: MAX_PULL_LIMIT,
  requestTimeoutMs: 30_000,
  maxAttempts: 4,
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
  maxFutureSkewMs: MAX_FUTURE_SKEW_MS,
};

/**
 * Why a sync stopped: a transport failure after its retries, `no-progress`
 * (the push loop exceeded its round budget), `disposed` (the engine was
 * replaced, as after an app restart), or `unsendable` (status only: some
 * pending writes would make the server refuse the whole batch).
 */
export type SyncFailure = TransportError | { readonly code: "no-progress" | "disposed" | "unsendable"; readonly message: string };

/** What the «data safe in the cloud» indicator shows. `pending`: local writes the server has not confirmed. */
export type SyncStatus =
  | { readonly state: "idle"; readonly pending: number; readonly lastSyncedAt: number | null }
  | { readonly state: "syncing"; readonly pending: number }
  | { readonly state: "offline"; readonly pending: number; readonly message: string }
  | { readonly state: "error"; readonly pending: number; readonly failure: SyncFailure };

/** True only when every local write is confirmed by the server and the last sync succeeded. */
export const isSafeInCloud = (status: SyncStatus): boolean => status.state === "idle" && status.pending === 0 && status.lastSyncedAt !== null;

/** A pending write the server would refuse; it stays in the outbox (nothing is dropped) and is reported. */
export interface Unsendable {
  readonly collection: string;
  readonly id: string;
  readonly hlc: string;
  readonly reason: string;
}

export interface SyncReport {
  /** Pending writes confirmed (applied or duplicate). */
  readonly acknowledged: number;
  /** Pending writes that lost to a newer version; the winner was applied locally. */
  readonly superseded: number;
  readonly restamped: readonly Restamp[];
  /** Pulled rows that changed the local archive. */
  readonly pulled: number;
  readonly quarantined: number;
  readonly unsendable: readonly Unsendable[];
}

interface Tally {
  acknowledged: number;
  superseded: number;
  restamped: Restamp[];
  pulled: number;
  quarantined: number;
  unsendable: Unsendable[];
}

const DISPOSED: SyncFailure = { code: "disposed", message: "the engine was disposed" };

/**
 * The client side of ADR 0002: push the outbox in batches, apply the results,
 * then pull by cursor until the server has nothing newer. Every step is one
 * atomic store operation that is safe to repeat, so a run can stop anywhere
 * (crash, `dispose`) and the next run continues from what was saved.
 */
export class SyncEngine {
  private readonly policy: SyncPolicy;
  private running: Promise<Result<SyncReport, SyncFailure>> | null = null;
  private disposed = false;
  private current: SyncStatus = { state: "idle", pending: 0, lastSyncedAt: null };
  private readonly listeners = new Set<(status: SyncStatus) => void>();
  private readonly stopListening: () => void;

  constructor(
    private readonly local: SyncedData,
    private readonly transport: SyncTransport,
    private readonly timing: SyncTiming,
    policy: Partial<SyncPolicy> = {},
  ) {
    this.policy = { ...DEFAULT_SYNC_POLICY, ...policy };
    if (!(this.policy.pushBatch >= 1 && this.policy.pushBatch <= MAX_PUSH_BATCH)) throw new RangeError(`pushBatch must be 1-${MAX_PUSH_BATCH}`);
    if (!(this.policy.pullLimit >= 1 && this.policy.pullLimit <= MAX_PULL_LIMIT)) throw new RangeError(`pullLimit must be 1-${MAX_PULL_LIMIT}`);
    if (!(this.policy.maxAttempts >= 1)) throw new RangeError("maxAttempts must be at least 1");
    this.stopListening = local.store.onLocalWrite(() => void this.refreshPending());
    void this.refreshPending();
  }

  status(): SyncStatus {
    return this.current;
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** One full push and pull. Calls made while a run is in progress join that run. */
  sync(): Promise<Result<SyncReport, SyncFailure>> {
    if (this.disposed) return Promise.resolve(err(DISPOSED));
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Stop for good, as when the app closes: a run in progress stops at its next step and writes nothing more. */
  dispose(): void {
    this.disposed = true;
    this.stopListening();
    this.listeners.clear();
  }

  private emit(status: SyncStatus): void {
    if (this.disposed) return;
    this.current = status;
    for (const listener of this.listeners) listener(status);
  }

  private async refreshPending(): Promise<void> {
    const pending = (await this.local.store.outbox()).length;
    if (this.current.state !== "syncing") this.emit({ ...this.current, pending });
  }

  private async run(): Promise<Result<SyncReport, SyncFailure>> {
    this.emit({ state: "syncing", pending: this.current.pending });
    const tally: Tally = { acknowledged: 0, superseded: 0, restamped: [], pulled: 0, quarantined: 0, unsendable: [] };
    const outcome = await this.cycle(tally);
    if (this.disposed) return err(DISPOSED);
    const pending = (await this.local.store.outbox()).length;
    if (!outcome.ok) {
      const failure = outcome.error;
      this.emit(failure.code === "network" ? { state: "offline", pending, message: failure.message } : { state: "error", pending, failure });
      return outcome;
    }
    if (tally.unsendable.length > 0) {
      const message = `${tally.unsendable.length} pending writes the server would refuse: ${tally.unsendable[0]?.reason ?? ""}`;
      this.emit({ state: "error", pending, failure: { code: "unsendable", message } });
    } else {
      this.emit({ state: "idle", pending, lastSyncedAt: this.local.ctx.now() });
    }
    return ok(tally);
  }

  private async cycle(tally: Tally): Promise<Result<void, SyncFailure>> {
    const pushed = await this.pushAll(tally);
    if (!pushed.ok) return pushed;
    return this.pullAll(tally);
  }

  /** Outbox entries split into what the server accepts and what would make it refuse the whole batch. */
  private async sendable(tally: Tally): Promise<readonly WireRecord[]> {
    const rows: WireRecord[] = [];
    tally.unsendable = [];
    for (const record of await this.local.store.outbox()) {
      const wire = WireRecordSchema.safeParse(toWire(record));
      if (wire.success) rows.push(wire.data);
      else tally.unsendable.push({ collection: record.collection, id: record.id, hlc: record.hlc, reason: wire.error.issues[0]?.message ?? "invalid" });
    }
    return rows;
  }

  private async pushAll(tally: Tally): Promise<Result<void, SyncFailure>> {
    const { store, clock, ctx } = this.local;
    // Each round confirms or re-stamps something unless newer local writes replaced every entry sent.
    const initial = await this.sendable(tally);
    const budget = Math.ceil(initial.length / this.policy.pushBatch) + 16;
    for (let round = 0; ; round++) {
      const rows = round === 0 ? initial : await this.sendable(tally);
      if (this.disposed) return err(DISPOSED);
      if (rows.length === 0) return ok(undefined);
      if (round >= budget) return err({ code: "no-progress", message: `outbox not empty after ${budget} push rounds` });
      const batch = rows.slice(0, this.policy.pushBatch);
      const reply = await this.call(() => this.transport.push(batch));
      if (!reply.ok) return reply;
      clock.correctOffset(reply.value.serverTime);
      let rejected = false;
      for (const [i, result] of reply.value.results.entries()) {
        const row = batch[i];
        if (row === undefined) continue;
        const key = { collection: row.collection, id: row.id };
        switch (result.status) {
          case "applied":
          case "duplicate":
            clock.confirm(result.hlc);
            if (await store.markAcknowledged(key, row.hlc)) tally.acknowledged += 1;
            break;
          case "superseded": {
            // The winner first, then the ack: a crash in between only repeats an idempotent push.
            const winner: StoredRecord = { ...result.winner, id: row.id };
            const applied = await ingestRemote(ctx, [winner]);
            if (this.disposed) return err(DISPOSED);
            if (applied.ok) tally.quarantined += applied.value.quarantined;
            clock.confirm(result.winner.hlc);
            if (await store.markAcknowledged(key, row.hlc)) tally.superseded += 1;
            break;
          }
          case "rejected-future":
            rejected = true;
            break;
        }
        if (this.disposed) return err(DISPOSED);
      }
      if (rejected) tally.restamped.push(...(await store.restampFuture(reply.value.serverTime, this.policy.maxFutureSkewMs)));
    }
  }

  private async pullAll(tally: Tally): Promise<Result<void, SyncFailure>> {
    const { store, clock, ctx } = this.local;
    for (;;) {
      const cursor = await store.cursor();
      if (this.disposed) return err(DISPOSED);
      const reply = await this.call(() => this.transport.pull(cursor, this.policy.pullLimit));
      if (!reply.ok) return reply;
      const page = reply.value;
      clock.correctOffset(page.serverTime);
      // Rows and cursor in one transaction; invalid rows go to quarantine and do not block the cursor.
      const ingested = await ingestRemote(ctx, page.rows, page.nextCursor);
      if (this.disposed) return err(DISPOSED);
      if (!ingested.ok) return err({ code: "malformed-response", message: `invalid cursor ${page.nextCursor}` });
      tally.pulled += ingested.value.applied;
      tally.quarantined += ingested.value.quarantined;
      for (const row of page.rows) if (typeof row["hlc"] === "string" && WIRE_HLC_PATTERN.test(row["hlc"])) clock.confirm(row["hlc"]);
      if (!page.hasMore) return ok(undefined);
    }
  }

  /** One request with a deadline, retried with backoff and jitter while the failure is transient. */
  private async call<T>(request: () => Promise<Result<T, TransportError>>): Promise<Result<T, SyncFailure>> {
    for (let attempt = 1; ; attempt++) {
      const outcome = await this.timing.withDeadline(request(), this.policy.requestTimeoutMs);
      if (this.disposed) return err(DISPOSED);
      const result: Result<T, TransportError> = outcome.done ? outcome.value : err({ code: "network", message: `no answer in ${this.policy.requestTimeoutMs} ms` });
      if (result.ok) return result;
      const transient = result.error.code === "network" || result.error.code === "server" || result.error.code === "malformed-response";
      if (!transient || attempt >= this.policy.maxAttempts) return result;
      await this.timing.sleep(backoffDelay(this.policy, attempt, this.timing.random()));
      if (this.disposed) return err(DISPOSED);
    }
  }
}
