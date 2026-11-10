import { describe, expect, it } from "vitest";
import { bytesFromHex } from "@sinew/domain";
import { cleanBindKey, cleanMac, formatMac } from "./credentials";
import { currentWeighing, EMPTY_SESSION, ingest, WEIGHING_GAP_MS } from "./session";
import { FRAME_250, FRAME_WEIGHT, SYNTHETIC_KEY, SYNTHETIC_MAC } from "./test-support";
import { weighInIdFor, weighInOf } from "./record";
import { SCALE_MESSAGES } from "./messages";

const secrets = { key: bytesFromHex(SYNTHETIC_KEY), mac: bytesFromHex(SYNTHETIC_MAC) };
const T0 = 1_800_000_000_000;

describe("catalog", () => {
  it("has the same keys and the same {placeholders} in Italian and English, and no empty text", () => {
    const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(SCALE_MESSAGES.en).sort()).toEqual(Object.keys(SCALE_MESSAGES.it).sort());
    for (const key of Object.keys(SCALE_MESSAGES.it) as (keyof typeof SCALE_MESSAGES.it)[]) {
      expect(SCALE_MESSAGES.it[key].trim(), key).not.toBe("");
      expect(SCALE_MESSAGES.en[key].trim(), key).not.toBe("");
      expect(placeholders(SCALE_MESSAGES.en[key]), key).toEqual(placeholders(SCALE_MESSAGES.it[key]));
    }
  });
});

describe("secrets typed by the person", () => {
  it("accepts a key with separators or capitals and stores it as 32 lowercase hex characters", () => {
    expect(cleanBindKey("00112233 44556677-8899AABB:CCDDEEFF")).toBe(SYNTHETIC_KEY);
    expect(cleanBindKey("0011")).toBeNull();
    expect(cleanBindKey("zz112233445566778899aabbccddeeff")).toBeNull();
  });
  it("accepts a MAC with or without colons, or none", () => {
    expect(cleanMac("A4:C1:38:11:22:33")).toBe(SYNTHETIC_MAC);
    expect(cleanMac(" ")).toBe("");
    expect(cleanMac("A4:C1:38")).toBeNull();
    expect(formatMac(bytesFromHex(SYNTHETIC_MAC) ?? new Uint8Array())).toBe("A4:C1:38:11:22:33");
  });
});

describe("a listening session", () => {
  it("merges the weight frame and the 250 kHz frame into one complete weighing, values as broadcast", () => {
    let s = ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_WEIGHT }, { key: secrets.key ?? null, mac: secrets.mac ?? null });
    expect(currentWeighing(s)).toMatchObject({ weightKg: 70.3, heartRate: 75, impedance50kHzOhm: 512.3, complete: false });
    expect(currentWeighing(s)?.impedance250kHzOhm).toBeUndefined();
    s = ingest(s, { atMs: T0 + 3000, data: FRAME_250 }, { key: secrets.key ?? null, mac: secrets.mac ?? null });
    expect(currentWeighing(s)).toMatchObject({ weightKg: 70.3, impedance250kHzOhm: 401.1, complete: true });
  });

  it("a frame after a long pause starts another weighing", () => {
    const sec = { key: secrets.key ?? null, mac: secrets.mac ?? null };
    let s = ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_WEIGHT }, sec);
    s = ingest(s, { atMs: T0 + WEIGHING_GAP_MS + 1, data: FRAME_WEIGHT }, sec);
    expect(currentWeighing(s)?.startedAtMs).toBe(T0 + WEIGHING_GAP_MS + 1);
  });

  it("says why a packet cannot be read and never invents a weight", () => {
    const keyOnly = { key: secrets.key ?? null, mac: null };
    expect(ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_WEIGHT }, keyOnly).failure).toBe("needs-mac");
    expect(ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_WEIGHT }, { key: null, mac: secrets.mac ?? null }).failure).toBe("needs-key");
    const wrong = ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_WEIGHT }, { key: bytesFromHex("ffeeddccbbaa99887766554433221100"), mac: secrets.mac ?? null });
    expect(wrong.failure).toBe("wrong-secrets");
    expect(currentWeighing(wrong)).toBeNull();
    expect(ingest(EMPTY_SESSION, { atMs: T0, data: new Uint8Array([1, 2]) }, keyOnly).failure).toBe("unreadable");
  });

  it("an impedance-only frame is not a weighing to save", () => {
    const s = ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_250 }, { key: secrets.key ?? null, mac: secrets.mac ?? null });
    expect(currentWeighing(s)).toBeNull();
  });
});

describe("the weigh-in of a weighing", () => {
  it("is a scale weigh-in with the weight and an id of the minute it started", () => {
    const sec = { key: secrets.key ?? null, mac: secrets.mac ?? null };
    const weighing = currentWeighing(ingest(EMPTY_SESSION, { atMs: T0, data: FRAME_WEIGHT }, sec));
    if (weighing === null) throw new Error("no weighing");
    const made = weighInOf(weighing);
    expect(made.ok && made.value).toMatchObject({ id: `5ca1e000-0000-4000-8000-${Math.floor(T0 / 60_000).toString(16).padStart(12, "0")}`, weightKg: 70.3, source: "scale" });
    expect(weighInIdFor({ ...weighing, startedAtMs: T0 + 59_000 })).toBe(weighInIdFor(weighing));
  });
});
