import type { Json } from "@sinew/data";

type Version = { readonly hlc: string; readonly deleted: boolean; readonly data: Json };

/** Key order does not matter in JSON objects. */
const canonical = (value: Json): string =>
  value === null || typeof value !== "object"
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? `[${(value as readonly Json[]).map(canonical).join(",")}]`
      : `{${Object.keys(value)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, Json>)[k] ?? null)}`)
          .join(",")}}`;

/** Same version: same stamp, same deletion, same data (a tombstone's data is irrelevant). */
export function canonicalSame(a: Version | undefined, b: Version | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.hlc !== b.hlc || a.deleted !== b.deleted) return false;
  return a.deleted || canonical(a.data) === canonical(b.data);
}
