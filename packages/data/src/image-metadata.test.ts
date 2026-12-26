import { describe, expect, it } from "vitest";
import { photoTakenOn, withoutMetadata } from "./image-metadata";

const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
const segment = (marker: number, body: readonly number[]): number[] => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
const has = (bytes: Uint8Array | null, text: string): boolean => bytes !== null && String.fromCharCode(...bytes).includes(text);

const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const JFIF = segment(0xe0, [...ascii("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const ICC = segment(0xe2, [...ascii("ICC_PROFILE\0"), 1, 1, 7]);
const TABLE = segment(0xdb, [0, 1, 2, 3]);
/** A scan whose data holds an escaped 0xFF and a restart marker: neither ends it. */
const SCAN = [...segment(0xda, [1, 2, 3]), 10, 0xff, 0x00, 11, 0xff, 0xd0, 12];
const EXIF = segment(0xe1, ascii("Exif\0\0GPSLatitude 45.0"));
const XMP = segment(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0<x/>"));

const chunk = (kind: string, body: readonly number[]): number[] => [...ascii(kind), body.length, 0, 0, 0, ...body, ...(body.length % 2 === 1 ? [0] : [])];
const webp = (...chunks: readonly number[][]): Uint8Array => {
  const body = chunks.flat();
  return Uint8Array.from([...ascii("RIFF"), 4 + body.length, 0, 0, 0, ...ascii("WEBP"), ...body]);
};

describe("withoutMetadata: JPEG", () => {
  it("drops EXIF (GPS), XMP, IPTC, comments, other APP2 and whatever follows the end; keeps the picture and its colours", () => {
    const dirty = Uint8Array.from([...SOI, ...JFIF, ...EXIF, ...XMP, ...ICC, ...segment(0xe2, ascii("MPF\0xx")), ...segment(0xed, ascii("Photoshop")), ...TABLE, ...segment(0xfe, ascii("home")), ...SCAN, ...segment(0xc4, [9]), ...SCAN, ...EOI, ...ascii("GPS clip")]);
    expect(withoutMetadata(dirty)).toEqual(Uint8Array.from([...SOI, ...JFIF, ...ICC, ...TABLE, ...SCAN, ...segment(0xc4, [9]), ...SCAN, ...EOI]));
  });

  it("leaves a clean picture byte for byte as it was", () => {
    const clean = Uint8Array.from([...SOI, ...JFIF, ...TABLE, ...SCAN, ...EOI]);
    expect(withoutMetadata(clean)).toEqual(clean);
  });

  it("refuses a picture that is cut or malformed instead of guessing", () => {
    expect(withoutMetadata(Uint8Array.from([...SOI, ...JFIF, ...SCAN]))).toBeNull();
    expect(withoutMetadata(Uint8Array.from([...SOI, 0xff, 0xe1, 0xff, 0xff, 1]))).toBeNull();
    expect(withoutMetadata(Uint8Array.from([...SOI, 0xff, 0xe1, 0, 0, 1, 2]))).toBeNull();
    expect(withoutMetadata(Uint8Array.from([...SOI, 1, 2, 3, 4]))).toBeNull();
  });
});

describe("withoutMetadata: WebP", () => {
  it("drops EXIF, XMP and unknown chunks, clears their flags and fixes the size", () => {
    const flags = 0x20 | 0x08 | 0x04;
    const rest = [0, 0, 0, 1, 0, 0, 1, 0, 0];
    const dirty = webp(chunk("VP8X", [flags, ...rest]), chunk("ICCP", [5]), chunk("VP8 ", [1, 2, 3]), chunk("EXIF", ascii("GPSLatitude")), chunk("XMP ", ascii("<x/>")), chunk("abcd", [1]));
    const clean = withoutMetadata(dirty);
    expect(clean).toEqual(webp(chunk("VP8X", [0x20, ...rest]), chunk("ICCP", [5]), chunk("VP8 ", [1, 2, 3])));
    expect(has(clean, "GPS")).toBe(false);
  });

  it("leaves a clean picture as it was, drops a trailer, and refuses a cut or empty one", () => {
    const clean = webp(chunk("VP8L", [1, 2, 3, 4]));
    expect(withoutMetadata(clean)).toEqual(clean);
    expect(withoutMetadata(Uint8Array.from([...clean, ...ascii("GPS")]))).toEqual(clean);
    expect(withoutMetadata(clean.slice(0, -2))).toBeNull();
    expect(withoutMetadata(webp(chunk("EXIF", [1])))).toBeNull();
  });
});

it("refuses anything that is neither", () => {
  expect(withoutMetadata(Uint8Array.from(ascii("<svg/>")))).toBeNull();
  expect(withoutMetadata(new Uint8Array())).toBeNull();
});

/** A JPEG whose EXIF holds only what the test needs: DateTimeOriginal "2026:03:14 07:30:00" in an Exif IFD (SNW-1102). */
function exifJpeg(date: string | null, little: boolean, tag = 0x9003): Uint8Array {
  const u16 = (n: number): number[] => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number): number[] => (little ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24] : [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const header = [...ascii(little ? "II" : "MM"), ...u16(42), ...u32(8)];
  // IFD0 at 8: one entry (ExifIFD pointer 0x8769 -> 26), next 0. Exif IFD at 26: one entry (tag, ASCII, 20 chars at 44), next 0.
  const ifd0 = [...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(26), ...u32(0)];
  const exifIfd = date === null ? [...u16(0), ...u32(0)] : [...u16(1), ...u16(tag), ...u16(2), ...u32(20), ...u32(44), ...u32(0)];
  const value = date === null ? [] : [...ascii(date), 0];
  const tiff = [...header, ...ifd0, ...exifIfd, ...value];
  return Uint8Array.from([...SOI, ...segment(0xe1, [...ascii("Exif\0\0"), ...tiff]), ...TABLE, ...SCAN, ...EOI]);
}

describe("photoTakenOn (SNW-1102)", () => {
  it.each([true, false])("reads DateTimeOriginal from the EXIF of a JPEG (little endian: %s)", (little) => {
    expect(photoTakenOn(exifJpeg("2026:03:14 07:30:00", little))).toBe("2026-03-14");
  });

  it("is null when there is no EXIF, no date, another tag, an impossible date, or the bytes are not a JPEG", () => {
    expect(photoTakenOn(Uint8Array.from([...SOI, ...JFIF, ...TABLE, ...SCAN, ...EOI]))).toBeNull();
    expect(photoTakenOn(exifJpeg(null, true))).toBeNull();
    expect(photoTakenOn(exifJpeg("2026:03:14 07:30:00", true, 0x0132))).toBeNull();
    expect(photoTakenOn(exifJpeg("2026:13:40 07:30:00", true))).toBeNull();
    expect(photoTakenOn(exifJpeg("0000:00:00 00:00:00", true))).toBeNull();
    expect(photoTakenOn(webp(chunk("VP8 ", [1, 2, 3, 4])))).toBeNull();
    expect(photoTakenOn(new Uint8Array(0))).toBeNull();
    expect(photoTakenOn(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).toBeNull();
  });
});
