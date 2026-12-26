import { isIsoDate, type IsoDate } from "@sinew/domain";
import { sniffImage } from "./full-backup";

/*
  What a camera writes around a picture (EXIF with the GPS position, XMP, IPTC, comments, a second picture or a clip after
  the end) never leaves the device. The app's own thumbnails are redrawn and carry none of it; this is the check for every
  picture on its way out, whatever its origin (for example a backup file made elsewhere). Colour profiles stay.
*/

const text = (bytes: Uint8Array, at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length));

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Segments that shape the picture: everything but APPn and comments, plus JFIF, the colour profile and Adobe's transform flag. */
function keptJpegSegment(marker: number, bytes: Uint8Array, at: number): boolean {
  if (marker === 0xfe) return false;
  if (marker < 0xe0 || marker > 0xef) return true;
  if (marker === 0xe0) return text(bytes, at + 4, 5) === "JFIF\0";
  if (marker === 0xe2) return text(bytes, at + 4, 12) === "ICC_PROFILE\0";
  return marker === 0xee && text(bytes, at + 4, 5) === "Adobe";
}

function cleanJpeg(bytes: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let at = 2;
  while (at + 1 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) return join([...parts, bytes.subarray(at, at + 2)]);
    if (at + 3 >= bytes.length) return null;
    const end = at + 2 + (((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0));
    if (end < at + 4 || end > bytes.length) return null;
    if (keptJpegSegment(marker, bytes, at)) parts.push(bytes.subarray(at, end));
    at = end;
    if (marker !== 0xda) continue;
    // Compressed data runs until a marker that is neither an escaped 0xFF nor a restart.
    const from = at;
    while (at + 1 < bytes.length) {
      const next = bytes[at + 1] ?? 0;
      if (bytes[at] === 0xff && next !== 0 && (next < 0xd0 || next > 0xd7)) break;
      at += 1;
    }
    parts.push(bytes.subarray(from, at));
  }
  return null;
}

const WEBP_CHUNKS: ReadonlySet<string> = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
const VP8X_EXIF_AND_XMP = 0x08 | 0x04;

function cleanWebp(bytes: Uint8Array): Uint8Array | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = 8 + view.getUint32(4, true);
  if (end > bytes.length) return null;
  const parts: Uint8Array[] = [];
  let picture = false;
  let at = 12;
  while (at + 8 <= end) {
    const kind = text(bytes, at, 4);
    const size = view.getUint32(at + 4, true);
    const next = at + 8 + size + (size % 2);
    if (at + 8 + size > end) return null;
    if (WEBP_CHUNKS.has(kind)) {
      const chunk = bytes.slice(at, Math.min(next, end));
      if (kind === "VP8X" && size > 0) chunk[8] = (chunk[8] ?? 0) & ~VP8X_EXIF_AND_XMP;
      else picture ||= kind === "VP8 " || kind === "VP8L" || kind === "ANMF";
      parts.push(chunk);
    }
    at = next;
  }
  if (!picture) return null;
  const head = bytes.slice(0, 12);
  new DataView(head.buffer).setUint32(4, 4 + parts.reduce((sum, part) => sum + part.length, 0), true);
  return join([head, ...parts]);
}

/** The same picture without metadata, or `null` when the bytes are not a WebP or JPEG that can be read to its end. */
export function withoutMetadata(bytes: Uint8Array): Uint8Array | null {
  const mime = sniffImage(bytes);
  if (mime === null) return null;
  return mime === "image/jpeg" ? cleanJpeg(bytes) : cleanWebp(bytes);
}

const TAG_EXIF_IFD = 0x8769;
const TAG_DATE_TIME_ORIGINAL = 0x9003;

/**
 * The day a JPEG was taken, from the one EXIF tag DateTimeOriginal («YYYY:MM:DD HH:MM:SS», the camera's own clock): only that date is read
 * and returned, nothing else of the metadata (the position, the device) is looked at. `null` for anything else: not a JPEG, no EXIF, no
 * such tag, an impossible date, a damaged structure. Nothing is guessed, and the thumbnail made from the picture carries none of it.
 */
export function photoTakenOn(bytes: Uint8Array): IsoDate | null {
  if (sniffImage(bytes) !== "image/jpeg") return null;
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return null;
    const end = at + 2 + (((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0));
    if (end < at + 4 || end > bytes.length) return null;
    if (marker === 0xe1 && text(bytes, at + 4, 6) === "Exif\0\0") return dateOfTiff(bytes.subarray(at + 10, end));
    at = end;
  }
  return null;
}

function dateOfTiff(tiff: Uint8Array): IsoDate | null {
  const order = text(tiff, 0, 2);
  if (order !== "II" && order !== "MM") return null;
  const little = order === "II";
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  if (tiff.length < 8 || view.getUint16(2, little) !== 42) return null;
  const find = (ifd: number, tag: number): number | null => {
    if (ifd + 2 > tiff.length) return null;
    const count = view.getUint16(ifd, little);
    for (let i = 0; i < count; i += 1) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > tiff.length) return null;
      if (view.getUint16(entry, little) === tag) return entry;
    }
    return null;
  };
  const pointer = find(view.getUint32(4, little), TAG_EXIF_IFD);
  if (pointer === null) return null;
  const exif = find(view.getUint32(pointer + 8, little), TAG_DATE_TIME_ORIGINAL);
  if (exif === null) return null;
  const length = view.getUint32(exif + 4, little);
  const from = view.getUint32(exif + 8, little);
  if (view.getUint16(exif + 2, little) !== 2 || length < 19 || from + 19 > tiff.length) return null;
  const match = /^(\d{4}):(\d{2}):(\d{2}) /.exec(text(tiff, from, 11));
  if (match === null) return null;
  const day = `${match[1]}-${match[2]}-${match[3]}`;
  return isIsoDate(day) ? day : null;
}
