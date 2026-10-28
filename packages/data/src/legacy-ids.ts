/**
 * Deterministic ids for the legacy importer (ADR 0005): a UUID version 5 (RFC 9562 §5.5) of the
 * legacy path of a row in a fixed namespace. The same row of the old Engine always becomes the same
 * Sinew record, so importing again never duplicates anything.
 *
 * SHA-1 is computed here, synchronously, so the plan stays a pure synchronous function. It is not
 * used for security: only to name rows and to fingerprint the data of a record.
 */

/** Namespace of every id this importer derives. Fixed forever: changing it would duplicate every imported row. */
export const LEGACY_NAMESPACE = "4b9c7a1e-2f3d-4e5a-8b6c-7d8e9f0a1b2c";

const K = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6] as const;

const rotl = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0;

/** SHA-1 (FIPS 180-4) of the bytes. */
export function sha1(bytes: Uint8Array): Uint8Array {
  const length = bytes.length;
  const padded = Math.ceil((length + 9) / 64) * 64;
  const buffer = new Uint8Array(padded);
  buffer.set(bytes);
  buffer[length] = 0x80;
  const view = new DataView(buffer.buffer);
  const bits = length * 8;
  view.setUint32(padded - 8, Math.floor(bits / 0x1_0000_0000));
  view.setUint32(padded - 4, bits >>> 0);
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const w = new Uint32Array(80);
  for (let offset = 0; offset < padded; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 80; i++) w[i] = rotl((w[i - 3] ?? 0) ^ (w[i - 8] ?? 0) ^ (w[i - 14] ?? 0) ^ (w[i - 16] ?? 0), 1);
    let [a, b, c, d, e] = [h[0] ?? 0, h[1] ?? 0, h[2] ?? 0, h[3] ?? 0, h[4] ?? 0];
    for (let i = 0; i < 80; i++) {
      const round = Math.floor(i / 20);
      const f = round === 0 ? (b & c) | (~b & d) : round === 2 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const t = (rotl(a, 5) + (f >>> 0) + e + (K[round as 0 | 1 | 2 | 3]) + (w[i] ?? 0)) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = t;
    }
    h[0] = ((h[0] ?? 0) + a) >>> 0;
    h[1] = ((h[1] ?? 0) + b) >>> 0;
    h[2] = ((h[2] ?? 0) + c) >>> 0;
    h[3] = ((h[3] ?? 0) + d) >>> 0;
    h[4] = ((h[4] ?? 0) + e) >>> 0;
  }
  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  h.forEach((word, i) => outView.setUint32(i * 4, word));
  return out;
}

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

function uuidBytes(uuid: string): Uint8Array {
  const digits = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/.test(digits)) throw new RangeError(`not a lowercase UUID: ${uuid}`);
  return Uint8Array.from({ length: 16 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
}

/** UUID version 5 of `name` in `namespace`, lowercase. */
export function uuidV5(namespace: string, name: string): string {
  const ns = uuidBytes(namespace);
  const text = new TextEncoder().encode(name);
  const input = new Uint8Array(ns.length + text.length);
  input.set(ns);
  input.set(text, ns.length);
  const bytes = sha1(input).slice(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const h = hex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** The id of the Sinew record that a legacy row becomes: one per (collection, legacy path). */
export const legacyRecordId = (collection: string, legacyPath: string): string => uuidV5(LEGACY_NAMESPACE, `${collection}\u0000${legacyPath}`);

/** A short fingerprint of a text (the canonical JSON of a record's data). */
export const fingerprint = (text: string): string => `sha1:${hex(sha1(new TextEncoder().encode(text)))}`;

/**
 * A legacy key as a path segment of at most `max` characters. A key that fits is kept as it is (so the ids of every
 * ordinary row stay what they were); a longer one keeps its first characters and ends with `~` and 16 hex digits of
 * its SHA-1, so two long keys that share a prefix never become the same path, record id or quarantine id.
 */
export function pathKey(key: unknown, max: number): string {
  const text = String(key);
  if (text.length <= max) return text;
  return `${text.slice(0, max - 17)}~${fingerprint(text).slice(5, 21)}`;
}
