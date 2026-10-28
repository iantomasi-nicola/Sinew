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

/**
 * Deepest nesting a record's `data` may have: the data value itself is level 1, so `{ a: { b: 1 } }` is 2.
 * Real records stay far below (a workout with repeats inside phases is under 10). Above it the recursive
 * validators (Zod's `z.json()`, `canonicalJson`) would exhaust the call stack: a row that deep is refused
 * before any of them runs.
 */
export const MAX_RECORD_DATA_DEPTH = 64;

/**
 * Longest `data` as JSON text, in UTF-16 code units (`JSON.stringify(data).length`): 1 MiB, at most about 3 MB of
 * UTF-8. The largest real records (a long workout script, a recipe with notes) are a few kilobytes.
 */
export const MAX_RECORD_DATA_LENGTH = 1_048_576;

/**
 * Depth and JSON length of `data`, measured iteratively (no recursion, so no stack overflow) and stopping at
 * the first limit crossed, so a hostile value (deep, huge, or sharing sub-trees that expand exponentially) costs
 * at most about `MAX_RECORD_DATA_LENGTH` steps. The length counted is that of `JSON.stringify` for plain JSON;
 * what is not JSON is left to the schema.
 */
function dataLimitIssue(data: unknown): string | null {
  const pending: { readonly value: unknown; readonly depth: number }[] = [{ value: data, depth: 1 }];
  let length = 0;
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { value, depth } = next;
    if (value !== null && typeof value === "object") {
      if (depth > MAX_RECORD_DATA_DEPTH) return `data: nested deeper than ${MAX_RECORD_DATA_DEPTH} levels`;
      const children = Array.isArray(value) ? (value as readonly unknown[]) : Object.values(value);
      // Brackets, plus the commas between members.
      length += 2 + Math.max(0, children.length - 1);
      if (!Array.isArray(value)) for (const key of Object.keys(value)) length += JSON.stringify(key).length + 1;
      for (const child of children) pending.push({ value: child, depth: depth + 1 });
    } else {
      length += typeof value === "string" ? JSON.stringify(value).length : String(value).length;
    }
    if (length > MAX_RECORD_DATA_LENGTH) return `data: longer than ${MAX_RECORD_DATA_LENGTH} characters as JSON`;
  }
  return null;
}

const isIdentified = (data: Json): data is { readonly id: Json } => data !== null && typeof data === "object" && !Array.isArray(data) && Object.hasOwn(data, "id");

/** Every record that enters the store (network, backup, import, local write) goes through here. */
export function validateRecord(input: unknown, schemas: CollectionSchemas = {}): Result<StoredRecord, string> {
  if (input !== null && typeof input === "object") {
    const issue = dataLimitIssue((input as { readonly data?: unknown }).data);
    if (issue !== null) return err(issue);
  }
  const envelope = RecordSchema.safeParse(input);
  if (!envelope.success) return err(describeIssues(envelope.error));
  // z.json() validates but drops a `__proto__` key (Zod's own pollution guard): keep the original data, as the schemas above promise.
  const record: StoredRecord = { ...envelope.data, data: (input as { readonly data: Json }).data };
  const dataSchema = schemas[record.collection];
  // In a collection with a schema, data is an entity whose identity is the key: data naming another id (audit M4)
  // would show as a second item with that id, and saving it would write over the record under that other key.
  // Collections without a schema (for example `legacy_imports`, whose data.id names the record it marks) are free.
  if (dataSchema !== undefined && !record.deleted && isIdentified(record.data) && record.data.id !== record.id) {
    return err(`data.id: ${JSON.stringify(record.data.id)} differs from the record id "${record.id}"`);
  }
  // A tombstone's data is irrelevant (usually null): only live records answer to their collection schema.
  if (dataSchema !== undefined && !record.deleted) {
    const data = dataSchema.safeParse(record.data);
    if (!data.success) return err(`data: ${describeIssues(data.error)}`);
  }
  return ok(record);
}
