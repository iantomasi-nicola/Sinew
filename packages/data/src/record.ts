import { z } from "zod";
import { HLC_PATTERN } from "./hlc";
import type { Json } from "./json";
import { err, ok, type Result } from "@sinew/domain";

/** One row of the `records` table of ADR 0002, as the client sees it. A type alias, so it is assignable to `Json` (it is JSON). */
export type StoredRecord = {
  readonly collection: string;
  readonly id: string;
  readonly data: Json;
  readonly hlc: string;
  readonly deleted: boolean;
};

export interface RecordKey {
  readonly collection: string;
  readonly id: string;
}

/** Lowercase only: a key must have exactly one spelling, or one row would exist twice. */
const UUID_PATTERN = /^[0-9a-f-]+$/;

export const RecordSchema = z.object({
  collection: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  id: z.uuid().regex(UUID_PATTERN),
  data: z.json(),
  hlc: z.string().regex(HLC_PATTERN),
  deleted: z.boolean(),
}).superRefine((record, ctx) => {
  // The same rule as `push_records`: a live record carries data (not null), a tombstone carries none.
  // A record the server would refuse must not be valid here, or one bad row would block a whole batch.
  if (record.deleted && record.data !== null) ctx.addIssue({ code: "custom", path: ["data"], message: "a deleted record carries no data (null)" });
  if (!record.deleted && record.data === null) ctx.addIssue({ code: "custom", path: ["data"], message: "a live record needs data (not null)" });
});

/**
 * Optional per-collection schemas for `data`. They only validate: the stored
 * value is the original, so a field added by a newer app version survives a
 * round trip through an older one.
 */
export type CollectionSchemas = Readonly<Record<string, z.ZodType>>;

/** Collection then id, by code unit: the order IndexedDB uses for its compound key, so every store lists alike. */
export function compareKeys(a: RecordKey, b: RecordKey): number {
  if (a.collection !== b.collection) return a.collection < b.collection ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** What is wrong with an input, in one line a person can read. */
export function describeIssues(error: z.ZodError): string {
  const shown = error.issues.slice(0, 5).map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
  return error.issues.length > shown.length ? `${shown.join("; ")}; +${error.issues.length - shown.length} more` : shown.join("; ");
}

/** Every record that enters the store (network, backup, import, local write) goes through here. */
export function validateRecord(input: unknown, schemas: CollectionSchemas = {}): Result<StoredRecord, string> {
  const envelope = RecordSchema.safeParse(input);
  if (!envelope.success) return err(describeIssues(envelope.error));
  // z.json() validates but drops a `__proto__` key (Zod's own pollution guard): keep the original data, as the schemas above promise.
  const record: StoredRecord = { ...envelope.data, data: (input as { readonly data: Json }).data };
  const dataSchema = schemas[record.collection];
  // A tombstone's data is irrelevant (usually null): only live records answer to their collection schema.
  if (dataSchema !== undefined && !record.deleted) {
    const data = dataSchema.safeParse(record.data);
    if (!data.success) return err(`data: ${describeIssues(data.error)}`);
  }
  return ok(record);
}
