import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { RecordSchema } from "./record";
import { INTERVALS_NAMESPACE, nameUuid, sha1 } from "./name-uuid";

const DNS_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";
const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("sha1", () => {
  it("matches the FIPS 180 examples", () => {
    expect(hex(sha1(utf8("abc")))).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(hex(sha1(utf8("")))).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
    expect(hex(sha1(utf8("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")))).toBe("84983e441c3bd26ebaae4aa1f95129e5e54670f1");
  });

  it("agrees with Web Crypto on any input, block boundaries included (second, independent path)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 300 }), async (bytes) => {
        const reference = new Uint8Array(await crypto.subtle.digest("SHA-1", new Uint8Array(bytes)));
        expect(hex(sha1(bytes))).toBe(hex(reference));
      }),
      { numRuns: 300 },
    );
  });
});

describe("nameUuid", () => {
  it("matches the RFC example (DNS namespace, www.example.com)", () => {
    expect(nameUuid(DNS_NAMESPACE, "www.example.com")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("is a valid record id, stable, and different names give different ids", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), fc.string({ maxLength: 80 }), (a, b) => {
        const id = nameUuid(INTERVALS_NAMESPACE, a);
        expect(id).toBe(nameUuid(INTERVALS_NAMESPACE, a));
        expect(RecordSchema.shape.id.safeParse(id).success).toBe(true);
        if (a !== b) expect(nameUuid(INTERVALS_NAMESPACE, b)).not.toBe(id);
      }),
      { numRuns: 300 },
    );
  });
});
