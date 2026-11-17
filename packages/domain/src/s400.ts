import type { IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";
import type { ScaleMeasurementInput } from "./scalemeasurement";

/**
 * Reading the Xiaomi Body Composition Scale S400 broadcast (MiBeacon v5, service 0xFE95). Pure bytes in, values out: no
 * Bluetooth, no storage, and the bind key only passes through as an argument, it is never kept.
 *
 * Verification status (honest): the frame layout, the nonce rule, the 0x6E16 object and the 50/250 kHz impedance split come
 * from the `xiaomi-ble` parser and from the legacy spike (`scale-live.html`, a spike, not a validated design). The AES-128 and
 * CCM primitives are checked here against the published FIPS-197 and RFC 3610 vectors and against Node's own AES-CCM. NOT yet
 * checked against a real scale of the user: that is the first manual test of milestone R10, and every value stays RAW
 * (weight and impedance as broadcast; nothing derived, no body-composition formula lives here).
 */

export type S400Error =
  | "bad-key"
  | "bad-mac"
  | "frame-too-short"
  | "mesh-frame"
  | "unsupported-version"
  | "needs-mac"
  | "needs-key"
  | "bad-tag"
  | "cut-object";

export type S400Object = Readonly<{ type: number; data: Uint8Array }>;

export type S400Reading = Readonly<{
  /** kg, one decimal as broadcast; absent when the scale sent no (or the «unstable» sentinel) mass. */
  weightKg?: number;
  /** bpm; absent when not measured. */
  heartRate?: number;
  /** Ohm at 50 kHz (present with a weight); the scale sends a frame with the 250 kHz reading separately. */
  impedance50kHzOhm?: number;
  impedance250kHzOhm?: number;
  /** The scale is switching off: all three fields were zero. */
  off: boolean;
}>;

export type S400Frame = Readonly<{
  version: number;
  encrypted: boolean;
  productId: number;
  /** Frame counter, extended with the 3 extra bytes of an encrypted frame. */
  counter: number;
  /** The MAC carried by the frame, in the usual order, when it has one. */
  mac?: Uint8Array;
  /** No data object in this frame (the scale is idle). */
  empty: boolean;
  objects: readonly S400Object[];
  reading?: S400Reading;
}>;

// ------------------------------------------------------------------------------------------------ AES-128 (forward only)

const xtime = (a: number): number => ((a << 1) ^ ((a & 0x80) !== 0 ? 0x1b : 0)) & 0xff;
const rotl8 = (x: number, s: number): number => ((x << s) | (x >> (8 - s))) & 0xff;

const SBOX: Uint8Array = (() => {
  const box = new Uint8Array(256);
  let p = 1;
  let q = 1;
  do {
    p = (p ^ (p << 1) ^ ((p & 0x80) !== 0 ? 0x1b : 0)) & 0xff;
    q = (q ^ (q << 1)) & 0xff;
    q = (q ^ (q << 2)) & 0xff;
    q = (q ^ (q << 4)) & 0xff;
    if ((q & 0x80) !== 0) q ^= 0x09;
    box[p] = q ^ rotl8(q, 1) ^ rotl8(q, 2) ^ rotl8(q, 3) ^ rotl8(q, 4) ^ 0x63;
  } while (p !== 1);
  box[0] = 0x63;
  return box;
})();

function expandKey(key: Uint8Array): Uint8Array {
  const w = new Uint8Array(176);
  w.set(key);
  let rc = 1;
  for (let i = 16; i < 176; i += 4) {
    let t = [w[i - 4] ?? 0, w[i - 3] ?? 0, w[i - 2] ?? 0, w[i - 1] ?? 0];
    if (i % 16 === 0) {
      t = [(SBOX[t[1] ?? 0] ?? 0) ^ rc, SBOX[t[2] ?? 0] ?? 0, SBOX[t[3] ?? 0] ?? 0, SBOX[t[0] ?? 0] ?? 0];
      rc = xtime(rc);
    }
    for (let j = 0; j < 4; j++) w[i + j] = (w[i - 16 + j] ?? 0) ^ (t[j] ?? 0);
  }
  return w;
}

function encryptBlock(w: Uint8Array, input: Uint8Array): Uint8Array {
  let s = new Uint8Array(16);
  for (let i = 0; i < 16; i++) s[i] = (input[i] ?? 0) ^ (w[i] ?? 0);
  for (let round = 1; round <= 10; round++) {
    const t = new Uint8Array(16);
    for (let c = 0; c < 4; c++) for (let x = 0; x < 4; x++) t[x + 4 * c] = SBOX[s[x + 4 * ((c + x) % 4)] ?? 0] ?? 0;
    if (round < 10) {
      for (let c = 0; c < 4; c++) {
        const a0 = t[4 * c] ?? 0;
        const a1 = t[4 * c + 1] ?? 0;
        const a2 = t[4 * c + 2] ?? 0;
        const a3 = t[4 * c + 3] ?? 0;
        t[4 * c] = xtime(a0) ^ xtime(a1) ^ a1 ^ a2 ^ a3;
        t[4 * c + 1] = a0 ^ xtime(a1) ^ xtime(a2) ^ a2 ^ a3;
        t[4 * c + 2] = a0 ^ a1 ^ xtime(a2) ^ xtime(a3) ^ a3;
        t[4 * c + 3] = xtime(a0) ^ a0 ^ a1 ^ a2 ^ xtime(a3);
      }
    }
    for (let i = 0; i < 16; i++) t[i] = (t[i] ?? 0) ^ (w[16 * round + i] ?? 0);
    s = t;
  }
  return s;
}

/** One AES-128 block. Exported for the published test vectors. */
export function aes128Block(key: Uint8Array, block: Uint8Array): Uint8Array {
  return encryptBlock(expandKey(key), block);
}

// ------------------------------------------------------------------------------------------------ CCM (RFC 3610)

type Counter = (index: number) => Uint8Array;

function ccmCore(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, msg: Uint8Array, tagLength: number): { tag: Uint8Array; counter: Counter } {
  const w = expandKey(key);
  const L = 15 - nonce.length;
  const counter: Counter = (index) => {
    const a = new Uint8Array(16);
    a[0] = L - 1;
    a.set(nonce, 1);
    let rest = index;
    for (let j = 0; j < L; j++) {
      a[15 - j] = rest & 0xff;
      rest = (rest - (rest % 256)) / 256;
    }
    return encryptBlock(w, a);
  };
  let x: Uint8Array = new Uint8Array(16);
  const mac = (b: Uint8Array): void => {
    for (let i = 0; i < 16; i++) x[i] = (x[i] ?? 0) ^ (b[i] ?? 0);
    x = encryptBlock(w, x);
  };
  const b0 = new Uint8Array(16);
  b0[0] = (aad.length > 0 ? 64 : 0) | (((tagLength - 2) / 2) << 3) | (L - 1);
  b0.set(nonce, 1);
  let length = msg.length;
  for (let j = 0; j < L; j++) {
    b0[15 - j] = length & 0xff;
    length = (length - (length % 256)) / 256;
  }
  mac(b0);
  if (aad.length > 0) {
    const a = new Uint8Array(2 + aad.length);
    a[0] = aad.length >> 8;
    a[1] = aad.length & 0xff;
    a.set(aad, 2);
    for (let i = 0; i < a.length; i += 16) mac(a.subarray(i, i + 16));
  }
  for (let i = 0; i < msg.length; i += 16) mac(msg.subarray(i, i + 16));
  const s0 = counter(0);
  const tag = new Uint8Array(tagLength);
  for (let i = 0; i < tagLength; i++) tag[i] = (x[i] ?? 0) ^ (s0[i] ?? 0);
  return { tag, counter };
}

function xorStream(counter: Counter, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 16) {
    const stream = counter(i / 16 + 1);
    for (let j = 0; j < 16 && i + j < data.length; j++) out[i + j] = (data[i + j] ?? 0) ^ (stream[j] ?? 0);
  }
  return out;
}

/** Ciphertext followed by the tag. Used by the tests to build frames; a nonce of 7..13 bytes, a tag of 4..16 even bytes. */
export function ccmEncrypt(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array, tagLength: number): Uint8Array {
  const { tag, counter } = ccmCore(key, nonce, aad, plain, tagLength);
  const body = xorStream(counter, plain);
  const out = new Uint8Array(body.length + tagLength);
  out.set(body);
  out.set(tag, body.length);
  return out;
}

/** The plaintext, or `null` when the tag does not match (wrong key, wrong MAC or a damaged frame). */
export function ccmDecrypt(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, cipher: Uint8Array, tag: Uint8Array): Uint8Array | null {
  const plain = xorStream(ccmCore(key, nonce, aad, new Uint8Array(0), tag.length).counter, cipher);
  const expected = ccmCore(key, nonce, aad, plain, tag.length).tag;
  let diff = 0;
  for (let i = 0; i < tag.length; i++) diff |= (expected[i] ?? 0) ^ (tag[i] ?? 0);
  return diff === 0 ? plain : null;
}

// ------------------------------------------------------------------------------------------------ text helpers

const HEX = /^[0-9a-f]*$/i;

/** `null` unless the text is whole bytes of hex (separators `:`, `-` and spaces are ignored). */
export function bytesFromHex(text: string): Uint8Array | null {
  const clean = text.replace(/[\s:-]/g, "");
  if (clean.length % 2 !== 0 || !HEX.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function hexFromBytes(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The 16-byte bind key from its 32-hex text, or an error. The text is never kept nor logged here. */
export function parseBindKey(text: string): Result<Uint8Array, "bad-key"> {
  const bytes = /^[0-9a-f]{32}$/i.test(text.trim()) ? bytesFromHex(text.trim()) : null;
  return bytes === null ? err("bad-key") : ok(bytes);
}

/** The 6-byte MAC from `AA:BB:CC:DD:EE:FF` (or without separators), or an error. */
export function parseMac(text: string): Result<Uint8Array, "bad-mac"> {
  const bytes = /^([0-9a-f]{2}[:-]?){5}[0-9a-f]{2}$/i.test(text.trim()) ? bytesFromHex(text.trim()) : null;
  return bytes === null ? err("bad-mac") : ok(bytes);
}

// ------------------------------------------------------------------------------------------------ the 0x6E16 object

const OBJECT_BODY_COMPOSITION = 0x6e16;
const MASS_UNSTABLE = 0x7ff;
const HEART_RATE_NONE = 127;

/**
 * Object 0x6E16: a profile byte, then a little-endian uint32 = mass (11 bits, 0.1 kg) | heart rate (7 bits, +50 bpm) |
 * impedance (14 bits, 0.1 ohm); the last four bytes are not decoded by any source and are ignored. A frame with the weight
 * carries the 50 kHz impedance; a frame with neither weight nor heart rate carries the 250 kHz one.
 */
export function decodeBodyObject(body: Uint8Array): S400Reading | null {
  if (body.length !== 9) return null;
  const data = ((body[1] ?? 0) | ((body[2] ?? 0) << 8) | ((body[3] ?? 0) << 16) | ((body[4] ?? 0) << 24)) >>> 0;
  const rawMass = data & 0x7ff;
  const rawHr = (data >>> 11) & 0x7f;
  const rawImpedance = data >>> 18;
  const mass = rawMass === MASS_UNSTABLE ? 0 : rawMass;
  if (mass === 0 && rawHr === 0 && rawImpedance === 0) return { off: true };
  const hasHr = rawHr > 0 && rawHr < HEART_RATE_NONE;
  const weighed = mass !== 0 || rawHr !== 0;
  return {
    off: false,
    ...(mass !== 0 ? { weightKg: mass / 10 } : {}),
    ...(hasHr ? { heartRate: rawHr + 50 } : {}),
    ...(rawImpedance !== 0 ? (weighed ? { impedance50kHzOhm: rawImpedance / 10 } : { impedance250kHzOhm: rawImpedance / 10 }) : {}),
  };
}

// ------------------------------------------------------------------------------------------------ the frame

export type S400Secrets = Readonly<{ key?: Uint8Array; mac?: Uint8Array }>;

const FLAG_ENCRYPTED = 0x08;
const FLAG_MAC = 0x10;
const FLAG_CAPABILITY = 0x20;
const FLAG_OBJECT = 0x40;
const FLAG_MESH = 0x80;

/**
 * Parses the service data of one 0xFE95 broadcast. `secrets.mac` is used only when the frame does not carry the MAC;
 * `secrets.key` (16 bytes) is needed to read an encrypted frame. Anything that cannot be read is an error with a reason,
 * never a guess; a frame that simply has no data (the scale is idle) is `ok` with `empty: true`.
 */
export function parseS400Frame(data: Uint8Array, secrets: S400Secrets = {}): Result<S400Frame, S400Error> {
  if (data.length < 5) return err("frame-too-short");
  const control = (data[0] ?? 0) | ((data[1] ?? 0) << 8);
  const version = control >> 12;
  const productId = (data[2] ?? 0) | ((data[3] ?? 0) << 8);
  const baseCounter = data[4] ?? 0;
  const encrypted = (control & FLAG_ENCRYPTED) !== 0;
  if ((control & FLAG_MESH) !== 0) return err("mesh-frame");
  let at = 5;
  let mac: Uint8Array | undefined;
  if ((control & FLAG_MAC) !== 0) {
    if (data.length < 11) return err("frame-too-short");
    mac = Uint8Array.from(data.subarray(5, 11)).reverse();
    at = 11;
  }
  if ((control & FLAG_CAPABILITY) !== 0) {
    at += 1;
    if (data.length >= at && ((data[at - 1] ?? 0) & 0x20) !== 0) at += 1;
  }
  const base = { version, encrypted, productId, mac };
  const withMac = (frame: Omit<S400Frame, "mac">): S400Frame => ({ ...frame, ...(mac === undefined ? {} : { mac }) });
  if ((control & FLAG_OBJECT) === 0) return ok(withMac({ ...base, counter: baseCounter, empty: true, objects: [] }));

  let counter = baseCounter;
  let plain: Uint8Array;
  if (encrypted) {
    if (version < 4) return err("unsupported-version");
    if (data.length < at + 9) return err("frame-too-short");
    const usedMac = mac ?? secrets.mac;
    if (usedMac === undefined) return err("needs-mac");
    if (secrets.key === undefined) return err("needs-key");
    const extended = (data[data.length - 7] ?? 0) | ((data[data.length - 6] ?? 0) << 8) | ((data[data.length - 5] ?? 0) << 16);
    counter = baseCounter + extended * 256;
    const nonce = new Uint8Array(12);
    nonce.set(Uint8Array.from(usedMac).reverse(), 0);
    nonce.set(data.subarray(2, 5), 6);
    nonce.set(data.subarray(data.length - 7, data.length - 4), 9);
    const decrypted = ccmDecrypt(secrets.key, nonce, Uint8Array.of(0x11), data.subarray(at, data.length - 7), data.subarray(data.length - 4));
    if (decrypted === null) return err("bad-tag");
    plain = decrypted;
  } else {
    plain = data.subarray(at);
  }

  const objects: S400Object[] = [];
  let reading: S400Reading | undefined;
  for (let p = 0; p + 3 <= plain.length; ) {
    const type = (plain[p] ?? 0) | ((plain[p + 1] ?? 0) << 8);
    const length = plain[p + 2] ?? 0;
    if (p + 3 + length > plain.length) return err("cut-object");
    const body = plain.slice(p + 3, p + 3 + length);
    objects.push({ type, data: body });
    if (type === OBJECT_BODY_COMPOSITION) reading = decodeBodyObject(body) ?? reading;
    p += 3 + length;
  }
  return ok(withMac({ ...base, counter, empty: false, objects, ...(reading === undefined ? {} : { reading }) }));
}

// ------------------------------------------------------------------------------------------------ to a measurement

export type S400Context = Readonly<{
  id: string;
  day: IsoDate;
  /** Local minute of the day, supplied by the caller (no clock is read here). */
  minuteOfDay: number;
  /** Taken under the weighing protocol. The user says so; it is never guessed from a frame. */
  standard: boolean;
}>;

/**
 * A measurement draft from a reading that has a weight; pass it to `createScaleMeasurement`. A reading without weight
 * (switching off, or the 250 kHz-only frame) is not a measurement. Merging the two frames of one weighing is the caller's
 * job: this keeps each packet's values as broadcast.
 */
export function readingToMeasurementInput(reading: S400Reading, context: S400Context): ScaleMeasurementInput | null {
  if (reading.off || reading.weightKg === undefined) return null;
  return {
    id: context.id,
    day: context.day,
    minuteOfDay: context.minuteOfDay,
    weightKg: reading.weightKg,
    impedance50kHzOhm: reading.impedance50kHzOhm,
    impedance250kHzOhm: reading.impedance250kHzOhm,
    heartRateBpm: reading.heartRate,
    standard: context.standard,
    deviceModel: "Xiaomi Body Composition Scale S400",
  };
}

// ------------------------------------------------------------------------------------------------ one weighing, many frames

export type TimedReading = Readonly<{ atMs: number; reading: S400Reading }>;

/** What the scale sent for one person stepping on it, frames merged. Values are the LAST ones broadcast, as received. */
export type Weighing = Readonly<{
  startedAtMs: number;
  endedAtMs: number;
  weightKg?: number;
  heartRate?: number;
  impedance50kHzOhm?: number;
  impedance250kHzOhm?: number;
  /** Weight and both impedances were received. */
  complete: boolean;
}>;

/**
 * Merges the readings of one weighing: the scale sends the weight (with the 50 kHz impedance) and the 250 kHz impedance in
 * separate frames and repeats them. Frames closer than `gapMs` to the previous one belong to the same weighing; an «off»
 * frame closes it. Inside a weighing the latest value of each field wins; nothing is averaged or corrected. Weighings without
 * any value are dropped. Input order does not matter.
 */
export function groupWeighings(frames: readonly TimedReading[], gapMs: number): Result<readonly Weighing[], "invalid-gap"> {
  if (!Number.isFinite(gapMs) || gapMs <= 0) return err("invalid-gap");
  const sorted = frames.filter((f) => Number.isFinite(f.atMs)).slice().sort((a, b) => a.atMs - b.atMs);
  const out: Weighing[] = [];
  type Acc = { start: number; end: number; weightKg?: number; heartRate?: number; i50?: number; i250?: number };
  let current: Acc | null = null;
  const close = (): void => {
    if (current === null) return;
    const { start, end, weightKg, heartRate, i50, i250 } = current;
    if (weightKg !== undefined || i50 !== undefined || i250 !== undefined) {
      out.push({
        startedAtMs: start,
        endedAtMs: end,
        ...(weightKg === undefined ? {} : { weightKg }),
        ...(heartRate === undefined ? {} : { heartRate }),
        ...(i50 === undefined ? {} : { impedance50kHzOhm: i50 }),
        ...(i250 === undefined ? {} : { impedance250kHzOhm: i250 }),
        complete: weightKg !== undefined && i50 !== undefined && i250 !== undefined,
      });
    }
    current = null;
  };
  for (const { atMs, reading } of sorted) {
    if (reading.off) {
      close();
      continue;
    }
    if (current !== null && atMs - current.end > gapMs) close();
    const c: Acc = current ?? { start: atMs, end: atMs };
    c.end = atMs;
    if (reading.weightKg !== undefined) c.weightKg = reading.weightKg;
    if (reading.heartRate !== undefined) c.heartRate = reading.heartRate;
    if (reading.impedance50kHzOhm !== undefined) c.i50 = reading.impedance50kHzOhm;
    if (reading.impedance250kHzOhm !== undefined) c.i250 = reading.impedance250kHzOhm;
    current = c;
  }
  close();
  return ok(out);
}

/** A measurement draft from a merged weighing that has a weight; both impedances ride along when received. */
export function weighingToMeasurementInput(weighing: Weighing, context: S400Context): ScaleMeasurementInput | null {
  if (weighing.weightKg === undefined) return null;
  return readingToMeasurementInput(
    {
      off: false,
      weightKg: weighing.weightKg,
      ...(weighing.heartRate === undefined ? {} : { heartRate: weighing.heartRate }),
      ...(weighing.impedance50kHzOhm === undefined ? {} : { impedance50kHzOhm: weighing.impedance50kHzOhm }),
      ...(weighing.impedance250kHzOhm === undefined ? {} : { impedance250kHzOhm: weighing.impedance250kHzOhm }),
    },
    context,
  );
}
