import type { StoredRecord } from "@sinew/data";
import type { Result } from "@sinew/domain";

/** A row the screen could not read: it is left out of every calculation and reported, never a blank page. */
export interface Unreadable {
  readonly collection: string;
  readonly id: string;
  readonly reason: string;
}

export interface ReadRows<T> {
  readonly items: readonly T[];
  readonly unreadable: readonly Unreadable[];
}

/** Turn the live records of one collection into domain values through a bridge of `@sinew/data`, setting aside what the bridge refuses. */
export function readRows<T>(collection: string, records: readonly StoredRecord[], from: (data: unknown) => Result<T, string>): ReadRows<T> {
  const items: T[] = [];
  const unreadable: Unreadable[] = [];
  for (const record of records) {
    const read = from(record.data);
    if (read.ok) items.push(read.value);
    else unreadable.push({ collection, id: record.id, reason: read.error });
  }
  return { items, unreadable };
}
