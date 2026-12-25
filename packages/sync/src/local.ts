import { compareHlc, type CollectionSchemas, type DataContext, type LocalStore, type Snapshot, type StoredRecord } from "@sinew/data";
import { SyncClock, wallOf } from "./clock";

const keyOf = (r: { readonly collection: string; readonly id: string }): string => `${r.collection}\u0000${r.id}`;

/** A pending write that received a new stamp after a future-clock rejection. */
export interface Restamp {
  readonly collection: string;
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/**
 * The `LocalStore` the app and the engine share. Mutations pass through one
 * queue, so the engine can read the state and replace it with nothing written
 * in between (`exclusive`). It also lowers stamps after a `rejected-future`,
 * which `LocalStore` has no operation for: a write with a lower stamp is
 * `stale` by design. Until @sinew/data offers one, the re-stamp is a
 * `replaceAll` whose automatic restore point is removed right after.
 */
export interface SyncedStore extends LocalStore {
  /** Run `work` on the underlying store while no other mutation can start. */
  exclusive<T>(work: (raw: LocalStore) => Promise<T>): Promise<T>;
  /**
   * Rewind `clock` and give new stamps, in their original order, to the
   * pending writes outside the server window; the local record follows its
   * outbox entry unless something newer replaced it meanwhile.
   */
  restampFuture(serverTime: number, maxFutureSkewMs: number): Promise<readonly Restamp[]>;
  /** Called after every local write that changed something (the outbox grew). */
  onLocalWrite(listener: () => void): () => void;
}

export interface SyncedData {
  /** The context the app uses for every read and write: synced store, corrected clock, corrected time. */
  readonly ctx: DataContext;
  readonly store: SyncedStore;
  readonly clock: SyncClock;
}

export interface SyncedDataDeps {
  readonly store: LocalStore;
  /** This device's node id inside stamps: `[0-9a-z-]{1,64}`, stable for the install. */
  readonly node: string;
  /** Device time, epoch ms. */
  readonly now: () => number;
  readonly newId: () => string;
  readonly randomBytes: (length: number) => Uint8Array<ArrayBuffer>;
  readonly schemas?: CollectionSchemas;
  /** With schemas that arrive on demand: resolves when they are usable (`LazySchemas.load`). */
  readonly loadSchemas?: () => Promise<void>;
}

/**
 * Open the synced view of a local store (once per app start). The clock is
 * seeded from the archive, as `seedClock` of @sinew/data does, and remembers
 * that maximum as the bound for stamps issued before this start.
 */
export async function openSyncedData(deps: SyncedDataDeps): Promise<SyncedData> {
  const clock = new SyncClock(deps.node, deps.now, await deps.store.maxHlc());
  const store = createSyncedStore(deps.store, clock, deps.newId);
  const ctx: DataContext = {
    store,
    clock,
    newId: deps.newId,
    now: () => clock.now(),
    randomBytes: deps.randomBytes,
    ...(deps.schemas === undefined ? {} : { schemas: deps.schemas }),
    ...(deps.loadSchemas === undefined ? {} : { loadSchemas: deps.loadSchemas }),
  };
  return { ctx, store, clock };
}

function createSyncedStore(raw: LocalStore, clock: SyncClock, newId: () => string): SyncedStore {
  let tail: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  const exclusive = <T>(work: (store: LocalStore) => Promise<T>): Promise<T> => {
    const run = tail.then(
      () => work(raw),
      () => work(raw),
    );
    tail = run.catch(() => undefined);
    return run;
  };

  const restampFuture = (serverTime: number, maxFutureSkewMs: number): Promise<readonly Restamp[]> =>
    exclusive(async (store) => {
      clock.rewind(serverTime, maxFutureSkewMs);
      const acceptable = serverTime + maxFutureSkewMs;
      const outbox = await store.outbox();
      // The outbox is ordered by stamp, oldest first: new stamps keep that order.
      const late = outbox.filter((r) => wallOf(r.hlc) > acceptable);
      if (late.length === 0) return [];
      const old = new Map(late.map((r) => [keyOf(r), r]));
      const fresh = new Map<string, StoredRecord>(late.map((r) => [keyOf(r), { ...r, hlc: clock.tick() }]));
      const records = (await store.allRecords()).map((local) => {
        const before = old.get(keyOf(local));
        const next = fresh.get(keyOf(local));
        if (before === undefined || next === undefined) return local;
        return local.hlc === before.hlc || compareHlc(next.hlc, local.hlc) > 0 ? next : local;
      });
      const archived = new Set(records.map(keyOf));
      for (const [key, record] of fresh) if (!archived.has(key)) records.push(record);
      const next: Snapshot = {
        records,
        outbox: outbox.map((r) => fresh.get(keyOf(r)) ?? r),
        cursor: await store.cursor(),
      };
      const point = await store.replaceAll(next, { id: newId(), createdAt: clock.now(), reason: "restore" });
      await store.deleteRestorePoint(point.id);
      return late.map((r) => ({ collection: r.collection, id: r.id, from: r.hlc, to: fresh.get(keyOf(r))?.hlc ?? r.hlc }));
    });

  return {
    ...raw,
    async write(records) {
      const outcomes = await exclusive((store) => store.write(records));
      if (outcomes.includes("written")) for (const listener of listeners) listener();
      return outcomes;
    },
    markAcknowledged: (key, hlc) => exclusive((store) => store.markAcknowledged(key, hlc)),
    applyRemote: (rows, cursor) => exclusive((store) => store.applyRemote(rows, cursor)),
    replaceAll: (snapshot, point) => exclusive((store) => store.replaceAll(snapshot, point)),
    eraseAll: () => exclusive((store) => store.eraseAll()),
    exclusive,
    restampFuture,
    onLocalWrite(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
