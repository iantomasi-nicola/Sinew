import { toJson, type Json } from "./json";

/** Property names that can hold a secret (an API key, a token, the bind key of the scale). */
const SECRET_NAME = /(^|[^a-z])(api[-_ ]?key|key|token|secret|password|passwd|authorization|bind[-_ ]?key|service[-_ ]?role)([^a-z]|$)|apikey|bindkey/i;

/** The words of `camelCase` names apart, so that `mapKey` or `authToken` is recognised like `map_key`. */
const wordsOf = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2");

export const isSecretName = (name: string): boolean => SECRET_NAME.test(name) || SECRET_NAME.test(wordsOf(name));

const MAX_DEPTH = 40;

/**
 * A copy of a piece nobody maps, without the text of the properties whose name says «secret»: what is not understood is kept in
 * the quarantine, which goes into no backup but stays on the device in clear. Numbers and flags are kept, they are not keys.
 */
export function withoutSecretValues(value: unknown, depth = 0): Json {
  if (depth > MAX_DEPTH) return "[too deep]";
  if (Array.isArray(value)) return value.map((x) => withoutSecretValues(x, depth + 1));
  if (typeof value === "object" && value !== null) {
    const out: Record<string, Json> = {};
    // defineProperty: a key like __proto__ is data, never a prototype.
    for (const [k, v] of Object.entries(value)) Object.defineProperty(out, k, { value: typeof v === "string" && v !== "" && isSecretName(k) ? "[removed]" : withoutSecretValues(v, depth + 1), enumerable: true, writable: true, configurable: true });
    return out;
  }
  return toJson(value);
}
