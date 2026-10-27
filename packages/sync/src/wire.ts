import { z } from "zod";
import type { Json, StoredRecord } from "@sinew/data";

/**
 * The JSON of `push_records` and `pull_records` (supabase/migrations, README
 * «Contratto delle funzioni»). Every response is parsed here before the
 * engine looks at it: a malformed reply is a typed error, never a crash or a
 * half-applied state.
 */

/** Rows per `push_records` call: the server refuses a larger batch whole (22023). */
export const MAX_PUSH_BATCH = 500;
/** Largest page `pull_records` serves. */
export const MAX_PULL_LIMIT = 1000;
/** Protocol constant shared with the server: how far ahead of server time a stamp may be. */
export const MAX_FUTURE_SKEW_MS = 60_000;

/** `wall(15):counter(6):node`, node at most 64 characters: the server pattern, stricter than the local one. */
export const WIRE_HLC_PATTERN = /^[0-9]{15}:[0-9]{6}:[0-9a-z-]{1,64}$/;
/** What Postgres accepts as a uuid in `push_records` (any case; it answers in lower case). */
const WIRE_UUID_PATTERN = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** `char_length` counts code points, not UTF-16 units. */
const Collection = z.string().refine((s) => [...s].length >= 1 && [...s].length <= 64, "collection must be 1-64 characters");
const Uuid = z.string().regex(WIRE_UUID_PATTERN);
const Hlc = z.string().regex(WIRE_HLC_PATTERN);
/** bigint and epoch ms arrive as JSON numbers; beyond 2^53 they would silently round. */
const SafeNat = z.number().int().nonnegative().refine(Number.isSafeInteger, "not a safe integer");

/**
 * One row of a `push_records` batch, with the server's own checks: data is
 * required (not null) on a live record and null on a tombstone. A row that
 * fails this would make the server refuse the WHOLE batch.
 */
export const WireRecordSchema = z
  .object({ collection: Collection, id: Uuid, hlc: Hlc, deleted: z.boolean(), data: z.json() })
  .refine((r) => (r.deleted ? r.data === null : r.data !== null), "data must be null exactly when deleted");
/** The parsed shape, with the data layer's (read-only) `Json`. */
export type WireRecord = {
  readonly collection: string;
  readonly id: string;
  readonly hlc: string;
  readonly deleted: boolean;
  readonly data: Json;
};

const ResultHead = { collection: Collection, id: Uuid, hlc: Hlc };

export const PushResultSchema = z.discriminatedUnion("status", [
  z.object({ ...ResultHead, status: z.literal("applied") }),
  z.object({ ...ResultHead, status: z.literal("duplicate") }),
  z.object({ ...ResultHead, status: z.literal("rejected-future") }),
  z.object({ ...ResultHead, status: z.literal("superseded"), winner: WireRecordSchema }),
]);
export type PushResult = z.infer<typeof PushResultSchema>;

export const PushResponseSchema = z.object({ results: z.array(PushResultSchema), serverTime: SafeNat });
export type PushResponse = z.infer<typeof PushResponseSchema>;

/**
 * A pulled row: only `serverSeq` is checked here. The record fields go through
 * `ingestRemote` of @sinew/data, the single gate for records from outside, so
 * one bad row is quarantined instead of failing the whole page.
 */
export const PullRowSchema = z.object({ serverSeq: SafeNat.refine((n) => n > 0, "serverSeq starts at 1") }).loose();
export type PullRow = z.infer<typeof PullRowSchema>;

export const PullResponseSchema = z.object({
  rows: z.array(PullRowSchema),
  nextCursor: SafeNat,
  hasMore: z.boolean(),
  serverTime: SafeNat,
});
export type PullResponse = z.infer<typeof PullResponseSchema>;

/** The outgoing form of a local record. A tombstone's local data is irrelevant and is sent as null. */
export function toWire(record: StoredRecord): WireRecord {
  return { collection: record.collection, id: record.id, hlc: record.hlc, deleted: record.deleted, data: record.deleted ? null : record.data };
}

/** Postgres answers uuids in lower case: compare keys that way. */
export const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * Checks a parsed push reply against the request it answers: one result per
 * row, in order, echoing the row's key and stamp. Returns why it does not.
 */
export function pushMismatch(rows: readonly WireRecord[], response: PushResponse): string | null {
  if (response.results.length !== rows.length) return `${response.results.length} results for ${rows.length} rows`;
  for (const [i, result] of response.results.entries()) {
    const row = rows[i];
    if (row === undefined || result.collection !== row.collection || !sameId(result.id, row.id) || result.hlc !== row.hlc) {
      return `results[${i}] does not answer rows[${i}]`;
    }
    if (result.status === "superseded" && (result.winner.collection !== row.collection || !sameId(result.winner.id, row.id))) {
      return `results[${i}].winner is another record`;
    }
  }
  return null;
}

/** Checks a parsed pull page against the cursor and limit asked: rows after the cursor, ascending, the cursor never back. */
export function pullMismatch(cursor: number, limit: number, page: PullResponse): string | null {
  if (page.rows.length > limit) return `${page.rows.length} rows for a limit of ${limit}`;
  let previous = cursor;
  for (const [i, row] of page.rows.entries()) {
    if (row.serverSeq <= previous) return `rows[${i}].serverSeq ${row.serverSeq} is not after ${previous}`;
    previous = row.serverSeq;
  }
  if (page.nextCursor !== previous) return `nextCursor ${page.nextCursor}, expected ${previous}`;
  if (page.rows.length === 0 && page.hasMore) return "empty page with hasMore";
  return null;
}
