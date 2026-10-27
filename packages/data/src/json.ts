/** Anything JSON can carry. `null` is a value ("unknown"), distinct from `0` and from a missing key. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/**
 * Deterministic text form: object keys sorted, no whitespace. Two producers
 * that agree on the data agree on the text, whatever their key order, which
 * is what makes the backup checksum stable.
 */
export function canonicalJson(value: Json): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item as Json)).join(",")}]`;
  const object = value as { readonly [key: string]: Json };
  const members = Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key] as Json)}`);
  return `{${members.join(",")}}`;
}

/**
 * Best-effort JSON copy of something that failed validation, so the original
 * payload can be shown and recovered later. Values JSON cannot carry
 * (`undefined`, cycles, bigint) degrade to their text form instead of throwing.
 */
export function toJson(value: unknown): Json {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : (JSON.parse(text) as Json);
  } catch {
    return String(value);
  }
}
