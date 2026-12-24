import type { Json } from "./json";
import type { RecordKey, StoredRecord } from "./record";

/** A local write whose stamp had to change (for example a stamp too far in the future for the server). */
export interface Restamp {
  readonly collection: string;
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/** `written`: the record is now the local version. `stale`: the store already holds this stamp or a newer one. */
export type WriteOutcome = "written" | "stale";

export interface ApplyOutcome {
  readonly applied: number;
  readonly ignored: number;
}

export type QuarantineSource = "remote" | "backup";

/** Why an input was refused. The file-level codes concern a whole backup; `invalid-record` concerns one row. */
export type QuarantineCode = "invalid-record" | "malformed-json" | "unsupported-version" | "invalid-structure" | "checksum-mismatch" | "import-conflict";

/** An input that failed validation: kept with its original payload so it can be seen and recovered, never dropped. */
export interface QuarantineEntry {
  readonly id: string;
  readonly source: QuarantineSource;
  readonly code: QuarantineCode;
  readonly reason: string;
  readonly payload: Json;
  /** Epoch ms, supplied by the caller. */
  readonly quarantinedAt: number;
}

/** The complete replaceable state of the local database. Secrets and quarantine are not part of it. */
export interface Snapshot {
  readonly records: readonly StoredRecord[];
  readonly outbox: readonly StoredRecord[];
  readonly cursor: number;
}

export type RestorePointReason = "restore" | "undo";

export interface RestorePointSummary {
  readonly id: string;
  readonly createdAt: number;
  readonly reason: RestorePointReason;
  readonly recordCount: number;
}

export interface RestorePoint extends RestorePointSummary {
  readonly snapshot: Snapshot;
}

export interface NewRestorePoint {
  readonly id: string;
  readonly createdAt: number;
  readonly reason: RestorePointReason;
}

/** Options every store factory takes. */
export interface StoreOptions {
  /**
   * Collections that live only on this device (caches, UI state, recent searches). Their records are kept in the
   * archive but never reach the outbox, a snapshot, a restore point or `allRecords`; the server cannot write them.
   * A tombstone written to one deletes the row for good (no other device has to learn of it).
   */
  readonly localOnly?: Iterable<string>;
}

/** A collection name, as a record carries it. */
export const COLLECTION_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** The declared local-only collections as a frozen set; a name that is not a valid collection name is a programming error. */
export function localOnlySet(options: StoreOptions | undefined): ReadonlySet<string> {
  const names = new Set(options?.localOnly ?? []);
  for (const name of names) if (!COLLECTION_NAME_PATTERN.test(name)) throw new Error(`localOnly: "${name}" is not a valid collection name`);
  return names;
}

/**
 * Everything the sync engine and the app need from local storage. The
 * implementations (memory, IndexedDB) satisfy one shared contract test, so
 * the engine can be proven on the memory one and run on the real one.
 *
 * Each method is atomic: it either happens entirely or not at all.
 */
export interface LocalStore {
  /**
   * The collections declared local-only when the store was created (see `StoreOptions`). Everything below that
   * speaks of "the archive" for sync purposes (`allRecords`, `outbox`, `applyRemote`, `replaceAll`, restore points)
   * leaves them out; `get`, `list`, `write` and `maxHlc` see them.
   */
  readonly localOnly: ReadonlySet<string>;

  /**
   * Local writes: for each record newer than the stored one, the archive and
   * the outbox are updated in the SAME transaction. The outbox keeps only the
   * latest version per key. If the transaction fails nothing changes.
   * A record of a local-only collection goes to the archive only; if it is a tombstone the row is deleted.
   */
  write(records: readonly StoredRecord[]): Promise<readonly WriteOutcome[]>;
  /** The stored record, tombstone included (`deleted: true`), or `undefined`. */
  get(key: RecordKey): Promise<StoredRecord | undefined>;
  /** Records of a collection ordered by id; tombstones are hidden unless asked for. */
  list(collection: string, options?: { readonly includeDeleted?: boolean }): Promise<readonly StoredRecord[]>;
  /** Every synced record, tombstones included, ordered by collection then id. Local-only collections are not included: read them with `list`. */
  allRecords(): Promise<readonly StoredRecord[]>;
  /** Highest stamp in the archive, to seed the clock after a restart. */
  maxHlc(): Promise<string | null>;

  /** Writes not yet confirmed by the server, oldest stamp first. */
  outbox(): Promise<readonly StoredRecord[]>;
  /**
   * The server confirmed `hlc` for `key`. The entry is removed only if it is
   * still that exact version: a newer local write replaced it and must still
   * be sent. Returns whether an entry was removed.
   */
  markAcknowledged(key: RecordKey, hlc: string): Promise<boolean>;

  /**
   * Give unconfirmed local writes a new stamp, atomically. For each change, if the outbox still holds `from`
   * for that key, the outbox entry takes `to`, and so does the archive record when it still has `from` or an
   * older stamp than `to` (a newer remote version that arrived meanwhile wins only if `to` is not newer).
   * A change whose outbox entry is gone or already newer is skipped. Returns the changes applied.
   */
  restamp(changes: readonly Restamp[]): Promise<readonly Restamp[]>;

  /** `server_seq` up to which the remote has been applied; 0 before the first pull. */
  cursor(): Promise<number>;
  /**
   * Apply rows received from the server, last-writer-wins by stamp (so the
   * result does not depend on order or repetition), and advance the cursor
   * (never backwards) in the same transaction. The outbox is not touched.
   * Rows of local-only collections are ignored (counted in `ignored`): the server is not trusted for device data.
   */
  applyRemote(rows: readonly StoredRecord[], cursor?: number): Promise<ApplyOutcome>;

  quarantine(entries: readonly QuarantineEntry[]): Promise<void>;
  listQuarantine(): Promise<readonly QuarantineEntry[]>;
  removeQuarantine(id: string): Promise<void>;

  /**
   * Overwrite the whole local state. In the same transaction, BEFORE the
   * overwrite, the current state is stored as a restore point; returns it.
   * Local-only collections are not part of the state: they are neither saved, cleared nor taken from `next`.
   */
  replaceAll(next: Snapshot, point: NewRestorePoint): Promise<RestorePointSummary>;
  listRestorePoints(): Promise<readonly RestorePointSummary[]>;
  getRestorePoint(id: string): Promise<RestorePoint | undefined>;
  deleteRestorePoint(id: string): Promise<void>;

  /** Device-only secrets (API keys, scale bind key): never in the archive, the outbox, a snapshot or a backup. */
  secrets(): Promise<Readonly<Record<string, string>>>;
  setSecret(name: string, value: string): Promise<void>;
  deleteSecret(name: string): Promise<void>;

  /** Empties everything above at once (records, outbox, cursor, quarantine, restore points, secrets), leaving the store as new. There is no way back. */
  eraseAll(): Promise<void>;
}
