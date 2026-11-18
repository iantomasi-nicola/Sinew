import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isIsoDate } from "./calendar";
import { groupWeighings, weighingToMeasurementInput, aes128Block, bytesFromHex, ccmDecrypt, ccmEncrypt, decodeBodyObject, hexFromBytes, parseBindKey, parseMac, parseS400Frame, readingToMeasurementInput } from "./s400";
import { createScaleMeasurement } from "./scalemeasurement";

const hex = (s: string): Uint8Array => {
  const b = bytesFromHex(s);
  if (b === null) throw new Error(s);
  return b;
};
// SYNTHETIC secrets, invented for these tests. They are not a real bind key or MAC.
const KEY = hex("00112233445566778899aabbccddeeff");
const MAC = hex("a4c138112233");
// Frames built with Node's own AES-128-CCM (independent of s400.ts): weight 70.3 kg, 75+... bpm, 50 kHz 512.3 ohm; and a 250 kHz-only frame of 401.1 ohm.
const FRAME_WEIGHT = hex("48580e4b07905f5b59c4a5419d0182934901000044454112");
const FRAME_250 = hex("48580e4b0876c4c97e42d3777bccb6299200000029cb269a");

describe("AES-128 and CCM against published vectors", () => {
  it("FIPS-197 appendix C.1", () => {
    const key = hex("000102030405060708090a0b0c0d0e0f");
    expect(hexFromBytes(aes128Block(key, hex("00112233445566778899aabbccddeeff")))).toBe("69c4e0d86a7b0430d8cdb78070b4c55a");
  });
  it("RFC 3610 packet vector #1, both directions", () => {
    const key = hex("c0c1c2c3c4c5c6c7c8c9cacbcccdcecf");
    const nonce = hex("00000003020100a0a1a2a3a4a5");
    const aad = hex("0001020304050607");
    const plain = hex("08090a0b0c0d0e0f101112131415161718191a1b1c1d1e");
    const out = ccmEncrypt(key, nonce, aad, plain, 8);
    expect(hexFromBytes(out)).toBe("588c979a61c663d2f066d0c2c0f989806d5f6b61dac38417e8d12cfdf926e0");
    expect(ccmDecrypt(key, nonce, aad, out.subarray(0, out.length - 8), out.subarray(out.length - 8))).toEqual(plain);
  });
  it("refuses a wrong tag or a changed byte", () => {
    const nonce = hex("00000003020100a0a1a2a3a4a5");
    const out = ccmEncrypt(KEY, nonce, hex("11"), hex("0102030405"), 4);
    const cipher = out.slice(0, 5);
    const tag = out.slice(5);
    expect(ccmDecrypt(KEY, nonce, hex("11"), cipher, tag)).not.toBeNull();
    const damaged = Uint8Array.from(cipher);
    damaged[0] = (damaged[0] ?? 0) ^ 1;
    expect(ccmDecrypt(KEY, nonce, hex("11"), damaged, tag)).toBeNull();
    expect(ccmDecrypt(hex("ffeeddccbbaa99887766554433221100"), nonce, hex("11"), cipher, tag)).toBeNull();
  });
  it("round trips any message length", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 0, maxLength: 80 }), fc.uint8Array({ minLength: 0, maxLength: 20 }), (msg, aad) => {
        const nonce = hex("0102030405060708090a0b0c");
        const out = ccmEncrypt(KEY, nonce, aad, msg, 4);
        expect(ccmDecrypt(KEY, nonce, aad, out.subarray(0, msg.length), out.subarray(msg.length))).toEqual(msg);
      }),
    );
  });
});

describe("parseS400Frame", () => {
  it("reads weight and the 50 kHz impedance of an encrypted frame (the heart-rate field is not exposed)", () => {
    const r = parseS400Frame(FRAME_WEIGHT, { key: KEY, mac: MAC });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toMatchObject({ version: 5, encrypted: true, empty: false, productId: 0x4b0e });
    expect(r.value.reading).toEqual({ off: false, weightKg: 70.3, impedance50kHzOhm: 512.3 });
    expect(Object.keys(r.value.reading ?? {})).not.toContain("heartRate");
    expect(r.value.counter).toBe(7 + 1 * 256);
  });
  it("reads the 250 kHz-only frame", () => {
    const r = parseS400Frame(FRAME_250, { key: KEY, mac: MAC });
    expect(r.ok && r.value.reading).toEqual({ off: false, impedance250kHzOhm: 401.1 });
  });
  it("says why it cannot read: no key, no MAC, wrong key, wrong MAC, damaged", () => {
    expect(parseS400Frame(FRAME_WEIGHT, { mac: MAC })).toEqual({ ok: false, error: "needs-key" });
    expect(parseS400Frame(FRAME_WEIGHT, { key: KEY })).toEqual({ ok: false, error: "needs-mac" });
    expect(parseS400Frame(FRAME_WEIGHT, { key: hex("ffeeddccbbaa99887766554433221100"), mac: MAC })).toEqual({ ok: false, error: "bad-tag" });
    expect(parseS400Frame(FRAME_WEIGHT, { key: KEY, mac: hex("a4c138112234") })).toEqual({ ok: false, error: "bad-tag" });
    const damaged = Uint8Array.from(FRAME_WEIGHT);
    damaged[8] = (damaged[8] ?? 0) ^ 0x80;
    expect(parseS400Frame(damaged, { key: KEY, mac: MAC })).toEqual({ ok: false, error: "bad-tag" });
    expect(parseS400Frame(hex("4858"), {})).toEqual({ ok: false, error: "frame-too-short" });
  });
  it("a frame with no data object is an idle scale, not an error", () => {
    const r = parseS400Frame(hex("08300e4b01"), {});
    expect(r.ok && r.value.empty).toBe(true);
  });
  it("never throws on any bytes", () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 60 }), (bytes) => {
      const r = parseS400Frame(bytes, { key: KEY, mac: MAC });
      expect(typeof r.ok).toBe("boolean");
    }), { numRuns: 500 });
  });
});

describe("decodeBodyObject", () => {
  const body = (mass: number, hr: number, imp: number): Uint8Array => {
    const u = (mass | (hr << 11) | (imp << 18)) >>> 0;
    return Uint8Array.of(0, u & 0xff, (u >>> 8) & 0xff, (u >>> 16) & 0xff, (u >>> 24) & 0xff, 0, 0, 0, 0);
  };
  it("mass 11 bits (0.1 kg), impedance 0.1 ohm; the heart-rate field only marks a weighing frame and is never returned; the unstable sentinel is no weight", () => {
    expect(decodeBodyObject(body(803, 20, 4500))).toEqual({ off: false, weightKg: 80.3, impedance50kHzOhm: 450 });
    expect(decodeBodyObject(body(0x7ff, 0, 0))).toEqual({ off: true });
    expect(decodeBodyObject(body(0, 127, 0))).toEqual({ off: false });
  });
  it("a wrong length is not decoded", () => {
    expect(decodeBodyObject(new Uint8Array(8))).toBeNull();
  });
});

describe("secrets text", () => {
  it("accepts 32 hex for the key and a MAC with or without separators; refuses the rest", () => {
    expect(parseBindKey("00112233445566778899AABBCCDDEEFF").ok).toBe(true);
    expect(parseBindKey("0011").ok).toBe(false);
    expect(parseBindKey("zz112233445566778899aabbccddeeff")).toEqual({ ok: false, error: "bad-key" });
    expect(parseMac("A4:C1:38:11:22:33").ok).toBe(true);
    expect(parseMac("a4c138112233").ok).toBe(true);
    expect(parseMac("a4c1381122")).toEqual({ ok: false, error: "bad-mac" });
  });
});

describe("readingToMeasurementInput", () => {
  const day = "2026-10-28";
  it("makes a draft that createScaleMeasurement accepts, raw as broadcast and never standard by itself", () => {
    if (!isIsoDate(day)) throw new Error(day);
    const r = parseS400Frame(FRAME_WEIGHT, { key: KEY, mac: MAC });
    const reading = r.ok ? r.value.reading : undefined;
    if (reading === undefined) throw new Error("no reading");
    const input = readingToMeasurementInput(reading, { id: "m1", day, minuteOfDay: 450, standard: false });
    expect(input).toMatchObject({ weightKg: 70.3, impedance50kHzOhm: 512.3, standard: false });
    if (input === null) throw new Error("no input");
    const made = createScaleMeasurement(input);
    expect(made.ok && made.value.complete).toBe(false); // only one frequency yet: not complete
  });
  it("a reading without weight is not a measurement", () => {
    if (!isIsoDate(day)) throw new Error(day);
    expect(readingToMeasurementInput({ off: true }, { id: "m", day, minuteOfDay: 1, standard: true })).toBeNull();
    expect(readingToMeasurementInput({ off: false, impedance250kHzOhm: 400 }, { id: "m", day, minuteOfDay: 1, standard: true })).toBeNull();
  });
});

describe("groupWeighings", () => {
  const w = (atMs: number, kg: number, i50: number): { atMs: number; reading: import("./s400").S400Reading } => ({ atMs, reading: { off: false, weightKg: kg, impedance50kHzOhm: i50 } });
  const z = (atMs: number, i250: number): { atMs: number; reading: import("./s400").S400Reading } => ({ atMs, reading: { off: false, impedance250kHzOhm: i250 } });
  const off = (atMs: number): { atMs: number; reading: import("./s400").S400Reading } => ({ atMs, reading: { off: true } });

  it("merges the weight frame and the 250 kHz frame of one weighing and keeps the latest repeats", () => {
    const r = groupWeighings([w(1000, 70.1, 500), w(2000, 70.3, 512), z(3000, 401), z(4000, 402)], 30_000);
    expect(r).toEqual({ ok: true, value: [{ startedAtMs: 1000, endedAtMs: 4000, weightKg: 70.3, impedance50kHzOhm: 512, impedance250kHzOhm: 402, complete: true }] });
  });
  it("a long silence or an off frame starts a new weighing; order of input does not matter", () => {
    const frames = [w(1000, 70, 500), off(5000), w(6000, 71, 510), z(100_000, 400)];
    const r = groupWeighings(frames, 30_000);
    expect(r.ok && r.value.map((x) => [x.weightKg, x.impedance250kHzOhm])).toEqual([[70, undefined], [71, undefined], [undefined, 400]]);
    expect(groupWeighings([...frames].reverse(), 30_000)).toEqual(r);
  });
  it("a weight alone is a weighing that is not complete; nothing is invented", () => {
    const r = groupWeighings([w(1, 80, 450)], 1000);
    expect(r.ok && r.value[0]).toEqual({ startedAtMs: 1, endedAtMs: 1, weightKg: 80, impedance50kHzOhm: 450, complete: false });
  });
  it("rejects a bad gap and drops empty weighings", () => {
    expect(groupWeighings([], 0)).toEqual({ ok: false, error: "invalid-gap" });
    expect(groupWeighings([off(1), { atMs: 2, reading: { off: false } }], 1000)).toEqual({ ok: true, value: [] });
  });
  it("makes a measurement draft with both impedances and createScaleMeasurement marks it complete", () => {
    const r = groupWeighings([w(1000, 70.3, 512), z(2000, 401)], 30_000);
    const weighing = r.ok ? r.value[0] : undefined;
    const today = "2026-10-28";
    if (weighing === undefined || !isIsoDate(today)) throw new Error("no weighing");
    const input = weighingToMeasurementInput(weighing, { id: "m2", day: today, minuteOfDay: 455, standard: true });
    if (input === null) throw new Error("no input");
    const made = createScaleMeasurement(input);
    expect(made.ok && made.value.complete).toBe(true);
  });
});
