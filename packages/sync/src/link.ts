import { checkRecord, ensureSchemas, compareHlc, undoRestore, type LocalStore, type Snapshot, type StoredRecord } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";
import type { SyncEngine, SyncFailure, SyncReport } from "./engine";
import type { SyncedData } from "./local";
import type { SyncTiming } from "./timing";
import type { SyncTransport, TransportError } from "./transport";
import { MAX_PULL_LIMIT } from "./wire";

/**
 * First access (ADR 0002, fixes defect #1 of the old Engine: data lost at the
 * first sign-in). A device is never synced before an explicit choice:
 *
 *   unlinked → linking (local and cloud counted, cloud snapshot verified)
 *            → linked (choice applied locally, restore point kept) → synced
 *
 * - «merge» sends the local records with their own stamps, like a normal sync:
 *   last writer wins per record, nothing is discarded (losers stay in history);
 * - «use cloud» replaces the local data with the cloud's; «use local» makes the
 *   local data win everywhere (cloud-only records are deleted). Both are
 *   destructive and need `{ confirm: true }`.
 *
 * Local data is replaced only in one `replaceAll`, which stores the previous
 * state as a restore point in the same transaction; `undo` returns to it while
 * the point exists.
 */
export type LinkChoice = "merge" | "use-cloud" | "use-local";

/** What survives a restart. `linking` is not saved: its snapshot is fetched again. */
export type SavedLink =
  | { readonly phase: "unlinked" }
  | { readonly phase: "linked" | "synced"; readonly choice: LinkChoice; readonly restorePointId: string };

export interface LinkStateStore {
  load(): Promise<SavedLink | null>;
  save(state: SavedLink): Promise<void>;
}

export interface LinkPreview {
  /** Live local records and how many of them the cloud has never confirmed. */
  readonly local: { readonly records: number; readonly pending: number };
  /** Live cloud records; `invalid` rows failed validation (quarantined), so the snapshot is incomplete. */
  readonly cloud: { readonly records: number; readonly invalid: number };
  /** Keys present on both sides with different versions. */
  readonly differing: number;
}

export type LinkState = SavedLink | { readonly phase: "linking"; readonly preview: LinkPreview };

export type LinkError =
  | { readonly code: "wrong-phase"; readonly phase: LinkState["phase"] }
  | { readonly code: "cloud-incomplete"; readonly invalid: number }
  | { readonly code: "not-confirmed" }
  | { readonly code: "restore-point-missing" }
  | TransportError;

export interface Applied {
  readonly restorePointId: string;
  /** The first sync after the choice; on failure the choice stays applied and `sync()` retries. */
  readonly sync: Result<SyncReport, SyncFailure>;
}

interface CloudSnapshot {
  readonly records: readonly StoredRecord[];
  readonly invalid: number;
  readonly cursor: number;
  readonly serverTime: number;
}

const keyOf = (r: { readonly collection: string; readonly id: string }): string => `${r.collection}\u0000${r.id}`;

export class LinkFlow {
  private state: LinkState;
  private snapshot: CloudSnapshot | null = null;

  private constructor(
    private readonly local: SyncedData,
    private readonly transport: SyncTransport,
    private readonly engine: SyncEngine,
    private readonly timing: SyncTiming,
    private readonly saved: LinkStateStore,
    initial: SavedLink,
    private readonly requestTimeoutMs: number,
  ) {
    this.state = initial;
  }

  static async open(deps: {
    readonly local: SyncedData;
    readonly transport: SyncTransport;
    readonly engine: SyncEngine;
    readonly timing: SyncTiming;
    readonly saved: LinkStateStore;
    readonly requestTimeoutMs?: number;
  }): Promise<LinkFlow> {
    const initial = (await deps.saved.load()) ?? { phase: "unlinked" };
    return new LinkFlow(deps.local, deps.transport, deps.engine, deps.timing, deps.saved, initial, deps.requestTimeoutMs ?? 30_000);
  }

  current(): LinkState {
    return this.state;
  }

  /** Read the whole cloud state (verified page by page) and compare it with the local one. Nothing is written. */
  async begin(): Promise<Result<LinkPreview, LinkError>> {
    if (this.state.phase !== "unlinked" && this.state.phase !== "linking") return err({ code: "wrong-phase", phase: this.state.phase });
    const fetched = await this.fetchCloud();
    if (!fetched.ok) return fetched;
    this.snapshot = fetched.value;
    const cloud = new Map(fetched.value.records.map((r) => [keyOf(r), r]));
    const records = await this.local.store.allRecords();
    const differing = records.filter((r) => {
      const other = cloud.get(keyOf(r));
      return other !== undefined && other.hlc !== r.hlc;
    }).length;
    const preview: LinkPreview = {
      local: { records: records.filter((r) => !r.deleted).length, pending: (await this.local.store.outbox()).length },
      cloud: { records: fetched.value.records.filter((r) => !r.deleted).length, invalid: fetched.value.invalid },
      differing,
    };
    this.state = { phase: "linking", preview };
    return ok(preview);
  }

  merge(): Promise<Result<Applied, LinkError>> {
    return this.apply("merge", mergePlan);
  }

  useCloud(options: { readonly confirm: true }): Promise<Result<Applied, LinkError>> {
    return options.confirm === true ? this.apply("use-cloud", cloudPlan) : Promise.resolve(err({ code: "not-confirmed" }));
  }

  useLocal(options: { readonly confirm: true }): Promise<Result<Applied, LinkError>> {
    if (options.confirm !== true) return Promise.resolve(err({ code: "not-confirmed" }));
    return this.apply("use-local", (local, cloud) => localPlan(local, cloud, () => this.local.clock.tick()));
  }

  /** Sync once linked; before the choice there is nothing to sync against. */
  async sync(): Promise<Result<SyncReport, SyncFailure | LinkError>> {
    if (this.state.phase !== "linked" && this.state.phase !== "synced") return err({ code: "wrong-phase", phase: this.state.phase });
    return this.settle(this.state.choice, this.state.restorePointId);
  }

  /**
   * Go back to the local data as it was before the choice. Only the device is
   * restored: what a sync already sent stays on the server (its losers are in
   * `record_history`). The device is unlinked again and asks anew.
   */
  async undo(): Promise<Result<void, LinkError>> {
    if (this.state.phase !== "linked" && this.state.phase !== "synced") return err({ code: "wrong-phase", phase: this.state.phase });
    const undone = await undoRestore(this.local.ctx, this.state.restorePointId);
    if (!undone.ok) return err({ code: "restore-point-missing" });
    await this.persist({ phase: "unlinked" });
    return ok(undefined);
  }

  private async apply(
    choice: LinkChoice,
    plan: (local: LocalState, cloud: CloudSnapshot) => Snapshot,
  ): Promise<Result<Applied, LinkError>> {
    const cloud = this.snapshot;
    if (this.state.phase !== "linking" || cloud === null) return err({ code: "wrong-phase", phase: this.state.phase });
    if (choice === "use-cloud" && cloud.invalid > 0) return err({ code: "cloud-incomplete", invalid: cloud.invalid });
    const { store, clock, ctx } = this.local;
    clock.correctOffset(cloud.serverTime);
    for (const r of cloud.records) {
      clock.observe(r.hlc);
      clock.confirm(r.hlc);
    }
    // Read and replace with no write in between; the restore point is stored in the same transaction.
    const point = await store.exclusive(async (raw) => raw.replaceAll(plan(await readLocal(raw), cloud), { id: ctx.newId(), createdAt: ctx.now(), reason: "restore" }));
    this.snapshot = null;
    await this.persist({ phase: "linked", choice, restorePointId: point.id });
    return ok({ restorePointId: point.id, sync: await this.settle(choice, point.id) });
  }

  private async settle(choice: LinkChoice, restorePointId: string): Promise<Result<SyncReport, SyncFailure>> {
    const result = await this.engine.sync();
    if (result.ok && this.state.phase !== "synced") await this.persist({ phase: "synced", choice, restorePointId });
    return result;
  }

  private async persist(state: SavedLink): Promise<void> {
    await this.saved.save(state);
    this.state = state;
  }

  /** Every page from cursor 0, checked like a pull; rows are validated but not applied. */
  private async fetchCloud(): Promise<Result<CloudSnapshot, TransportError>> {
    const records: StoredRecord[] = [];
    let invalid = 0;
    let cursor = 0;
    await ensureSchemas(this.local.ctx);
    for (;;) {
      const outcome = await this.timing.withDeadline(this.transport.pull(cursor, MAX_PULL_LIMIT), this.requestTimeoutMs);
      if (!outcome.done) return err({ code: "network", message: `no answer in ${this.requestTimeoutMs} ms` });
      if (!outcome.value.ok) return outcome.value;
      const page = outcome.value.value;
      for (const row of page.rows) {
        const checked = checkRecord(this.local.ctx, row);
        if (checked.ok) records.push(checked.value);
        else invalid += 1;
      }
      cursor = page.nextCursor;
      if (!page.hasMore) return ok({ records: latestPerKey(records), invalid, cursor, serverTime: page.serverTime });
    }
  }
}

interface LocalState {
  readonly records: readonly StoredRecord[];
  readonly outbox: readonly StoredRecord[];
}

async function readLocal(raw: LocalStore): Promise<LocalState> {
  return { records: await raw.allRecords(), outbox: await raw.outbox() };
}

/** A key appears once in a snapshot taken at one instant; across pages a replaced row may appear again, newer. */
function latestPerKey(records: readonly StoredRecord[]): StoredRecord[] {
  const latest = new Map<string, StoredRecord>();
  for (const r of records) {
    const current = latest.get(keyOf(r));
    if (current === undefined || compareHlc(r.hlc, current.hlc) > 0) latest.set(keyOf(r), r);
  }
  return [...latest.values()];
}

/**
 * Last writer wins on every key. The outbox keeps every pending write and
 * gains each local record the cloud lacks or has older, so the push sends
 * exactly what a normal sync would; local losers are kept in the restore point.
 */
function mergePlan(local: LocalState, cloud: CloudSnapshot): Snapshot {
  const remote = new Map(cloud.records.map((r) => [keyOf(r), r]));
  const merged = new Map(remote);
  for (const r of local.records) {
    const other = remote.get(keyOf(r));
    if (other === undefined || compareHlc(r.hlc, other.hlc) > 0) merged.set(keyOf(r), r);
  }
  const outbox = new Map(local.outbox.map((r) => [keyOf(r), r]));
  for (const r of local.records) {
    const other = remote.get(keyOf(r));
    if (!outbox.has(keyOf(r)) && (other === undefined || compareHlc(r.hlc, other.hlc) > 0)) outbox.set(keyOf(r), r);
  }
  return { records: [...merged.values()], outbox: [...outbox.values()], cursor: cloud.cursor };
}

/** The cloud's records exactly; local pending writes are dropped (kept in the restore point). */
function cloudPlan(_local: LocalState, cloud: CloudSnapshot): Snapshot {
  return { records: [...cloud.records], outbox: [], cursor: cloud.cursor };
}

/**
 * The local records win everywhere: a local record older than the cloud's gets
 * a new stamp (the clock has observed the whole cloud, so it is newer), a live
 * cloud-only record gets a tombstone. Identical versions are not sent again.
 */
function localPlan(local: LocalState, cloud: CloudSnapshot, tick: () => string): Snapshot {
  const remote = new Map(cloud.records.map((r) => [keyOf(r), r]));
  const records = new Map<string, StoredRecord>();
  const outbox = new Map(local.outbox.map((r) => [keyOf(r), r]));
  for (const r of local.records) {
    const other = remote.get(keyOf(r));
    const next = other !== undefined && compareHlc(r.hlc, other.hlc) < 0 ? { ...r, hlc: tick() } : r;
    records.set(keyOf(r), next);
    if (other === undefined || other.hlc !== next.hlc) outbox.set(keyOf(r), next);
  }
  for (const r of cloud.records) {
    if (records.has(keyOf(r))) continue;
    const next: StoredRecord = r.deleted ? r : { collection: r.collection, id: r.id, data: null, deleted: true, hlc: tick() };
    records.set(keyOf(r), next);
    if (!r.deleted) outbox.set(keyOf(r), next);
  }
  return { records: [...records.values()], outbox: [...outbox.values()], cursor: cloud.cursor };
}
