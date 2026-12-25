/*
  Reading a saved version of a record without knowing its collection (V1.6 history): which top-level fields differ between
  two versions, and a short human label for a record. Pure; it only looks at the shape of the data, never interprets it.
*/

const LABEL_FIELDS = ["name", "title", "label", "text", "note", "date", "day"] as const;
const MAX_LABEL = 60;

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Structural equality of plain JSON values (key order does not matter). */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
  }
  return false;
}

/** Names of the top-level fields whose value differs between `before` and `after`, sorted. Data that is not an object differs as a whole (`[]` when equal, `["(value)"]` otherwise). */
export function changedFields(before: unknown, after: unknown): readonly string[] {
  if (!isObject(before) || !isObject(after)) return same(before, after) ? [] : ["(value)"];
  const names = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...names].filter((name) => !same(before[name], after[name])).sort();
}

/** The first of a few well-known text fields that holds a non-empty string, cut to a short line; `null` when none does. */
export function recordLabel(data: unknown): string | null {
  if (!isObject(data)) return null;
  for (const field of LABEL_FIELDS) {
    const value = data[field];
    if (typeof value === "string" && value.trim() !== "") {
      const line = value.trim().replace(/\s+/g, " ");
      return line.length > MAX_LABEL ? `${line.slice(0, MAX_LABEL - 1)}…` : line;
    }
  }
  return null;
}
