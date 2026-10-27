import { compareHlc } from "./hlc";
import { compareKeys, type RecordKey, type StoredRecord } from "./record";
import type {
  ApplyOutcome,
  LocalStore,
  NewRestorePoint,
  QuarantineEntry,
  RestorePoint,
  RestorePointSummary,
  Restamp,
  Snapshot,
  WriteOutcome,
} from "./store";

const keyOf = ({ collection, id }: RecordKey): string => `${collection}\u0000${id}`;

/** Values enter and leave as copies, like IndexedDB's structured clone, so callers can never alias stored state. */
const copy = <T>(value: T): T => structuredClone(value);

const summary = ({ id, createdAt, reason, recordCount }: RestorePointSummary): RestorePointSummary => ({ id, createdAt, reason, recordCount });

/**
 * In-memory `LocalStore` for tests and for code that must run without a
 * browser. Every method decides what to change first and only then mutates
 * plain maps, which cannot fail, so each one is atomic.
 */
export function createMemoryStore(): LocalStore {
  const records = new Map<string, StoredRecord>();
  const outbox = new Map<string, StoredRecord>();
  const quarantine = new Map<string, QuarantineEntry>();
  const points = new Map<string, RestorePoint>();
  const secrets = new Map<string, string>();
  let cursor = 0;

  const snapshot = (): Snapshot => ({
    records: [...records.values()].sort(compareKeys),
    outbox: [...outbox.values()].sort((a, b) => compareHlc(a.hlc, b.hlc)),
    cursor,
  });

  return {
    write(input) {
      const outcomes: WriteOutcome[] = [];
      const accepted = new Map<string, StoredRecord>();
      for (const record of input) {
        const current = accepted.get(keyOf(record)) ?? records.get(keyOf(record));
        if (current !== undefined && compareHlc(record.hlc, current.hlc) <= 0) {
          outcomes.push("stale");
        } else {
          accepted.set(keyOf(record), copy(record));
          outcomes.push("written");
        }
      }
      for (const [key, record] of accepted) {
        records.set(key, record);
        outbox.set(key, copy(record));
      }
      return Promise.resolve(outcomes);
    },

    get: (key) => Promise.resolve(copy(records.get(keyOf(key)))),

    list(collection, options) {
      const rows = [...records.values()].filter((r) => r.collection === collection && (options?.includeDeleted === true || !r.deleted));
      return Promise.resolve(copy(rows.sort(compareKeys)));
    },

    allRecords: () => Promise.resolve(copy(snapshot().records)),

    maxHlc: () => Promise.resolve([...records.values()].reduce<string | null>((max, r) => (max === null || compareHlc(r.hlc, max) > 0 ? r.hlc : max), null)),

    outbox: () => Promise.resolve(copy(snapshot().outbox)),

    markAcknowledged(key, hlc) {
      const pending = outbox.get(keyOf(key));
      if (pending === undefined || pending.hlc !== hlc) return Promise.resolve(false);
      outbox.delete(keyOf(key));
      return Promise.resolve(true);
    },

    restamp(changes) {
      const done: Restamp[] = [];
      const nextOutbox = new Map<string, StoredRecord>();
      const nextRecords = new Map<string, StoredRecord>();
      for (const change of changes) {
        const key = keyOf(change);
        const pending = nextOutbox.get(key) ?? outbox.get(key);
        if (pending === undefined || pending.hlc !== change.from) continue;
        const moved: StoredRecord = { ...copy(pending), hlc: change.to };
        nextOutbox.set(key, moved);
        const stored = nextRecords.get(key) ?? records.get(key);
        if (stored === undefined || stored.hlc === change.from || compareHlc(change.to, stored.hlc) > 0) nextRecords.set(key, copy(moved));
        done.push(change);
      }
      for (const [key, record] of nextOutbox) outbox.set(key, record);
      for (const [key, record] of nextRecords) records.set(key, record);
      return Promise.resolve(done);
    },

    cursor: () => Promise.resolve(cursor),

    applyRemote(rows, nextCursor) {
      let applied = 0;
      const winners = new Map<string, StoredRecord>();
      for (const row of rows) {
        const current = winners.get(keyOf(row)) ?? records.get(keyOf(row));
        if (current === undefined || compareHlc(row.hlc, current.hlc) > 0) {
          winners.set(keyOf(row), copy(row));
          applied += 1;
        }
      }
      for (const [key, row] of winners) records.set(key, row);
      if (nextCursor !== undefined) cursor = Math.max(cursor, nextCursor);
      const outcome: ApplyOutcome = { applied, ignored: rows.length - applied };
      return Promise.resolve(outcome);
    },

    quarantine(entries) {
      for (const entry of entries) quarantine.set(entry.id, copy(entry));
      return Promise.resolve();
    },
    listQuarantine: () => Promise.resolve(copy([...quarantine.values()].sort((a, b) => a.quarantinedAt - b.quarantinedAt || (a.id < b.id ? -1 : 1)))),
    removeQuarantine(id) {
      quarantine.delete(id);
      return Promise.resolve();
    },

    replaceAll(next, point: NewRestorePoint) {
      const before = snapshot();
      const saved: RestorePoint = { ...point, recordCount: before.records.length, snapshot: before };
      const incoming = copy(next);
      points.set(point.id, saved);
      records.clear();
      outbox.clear();
      for (const record of incoming.records) records.set(keyOf(record), record);
      for (const record of incoming.outbox) outbox.set(keyOf(record), record);
      cursor = incoming.cursor;
      return Promise.resolve(summary(saved));
    },
    listRestorePoints: () => Promise.resolve([...points.values()].map(summary).sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))),
    getRestorePoint: (id) => Promise.resolve(copy(points.get(id))),
    deleteRestorePoint(id) {
      points.delete(id);
      return Promise.resolve();
    },

    secrets: () => Promise.resolve(Object.fromEntries(secrets)),
    setSecret(name, value) {
      secrets.set(name, value);
      return Promise.resolve();
    },
    deleteSecret(name) {
      secrets.delete(name);
      return Promise.resolve();
    },
  };
}
