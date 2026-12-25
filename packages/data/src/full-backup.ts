import { err, isPhotoPath, MAX_PHOTO_BYTES, ok, type Result } from "@sinew/domain";
import { z } from "zod";
import { importBackup, parseBackup, restoreBackup, exportBackup, type BackupError, type BackupOptions, type FileFailure, type ImportSummary, type RestoreSummary } from "./backup";
import type { DataContext } from "./context";
import { sha256Hex } from "./hash";
import { quarantineEntry } from "./ingest";
import { canonicalJson, type Json } from "./json";

/*
  «Full backup» (ADR 0010): the ordinary backup of the archive plus the thumbnails of the photos the records point to
  (food photos and progress photos, ADR 0009), in one self-describing JSON file. It is an opt-in second file: the
  ordinary backup, the records and the sync never carry a picture.

  File, version 1:
    { format, version, exportedAt, archive: <an ordinary backup file, verbatim>, images: [...], manifest }
  Each image: { path, mime, bytes, updatedAt, sha256, data (base64 of the bytes) }.
  - `archive` keeps its own checksum, so the records are verified exactly as in an ordinary backup;
  - `sha256` of every image is checked after decoding: a damaged picture is refused alone;
  - `manifest` is the SHA-256 of the canonical text of every image entry WITHOUT its `data`, plus the archive checksum:
    any change to the list of pictures or to what is said about them refuses the whole file.
  Pictures never enter a record, a log or the quarantine: a refused picture is kept as its path and a code only.
*/

export const FULL_BACKUP_FORMAT = "sinew-full-backup";
export const FULL_BACKUP_VERSION = 1;

/** Upper bound of pictures in one file (a personal archive has far fewer); keeps a hostile file from exhausting memory. */
export const MAX_FULL_BACKUP_IMAGES = 5_000;
const MAX_IMAGE_BASE64 = Math.ceil(MAX_PHOTO_BYTES / 3) * 4;

const MIME_TYPES = ["image/webp", "image/jpeg"] as const;
export type ImageMime = (typeof MIME_TYPES)[number];

/** One picture with its bytes. */
export interface ImageBytes {
  readonly path: string;
  readonly mime: ImageMime;
  readonly bytes: Uint8Array;
  /** `Food.photo.updatedAt` / `ProgressPhoto.updatedAt` of the version these bytes are. */
  readonly updatedAt: number;
}

/** Where this device keeps the thumbnails; the app adapts its own store to it. */
export interface ImageStorePort {
  get(path: string): Promise<ImageBytes | undefined>;
  put(image: ImageBytes): Promise<void>;
}

/** What the bytes really are, from their first bytes (not from a declared type): WebP or JPEG, else `null`. */
export function sniffImage(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const at = (offset: number, text: string): boolean => [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0));
  if (bytes.length >= 12 && at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  return null;
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function fromBase64(text: string): Uint8Array | null {
  if (text.length > MAX_IMAGE_BASE64 || !BASE64.test(text)) return null;
  const binary = atob(text);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

// ------------------------------------------------------------------------------- which pictures a record set points to

const OwnPhotoRef = z.object({ path: z.string(), updatedAt: z.number() });
const FoodWithPhoto = z.object({ photo: z.object({ source: z.literal("own"), path: z.string(), updatedAt: z.number() }) });

/** The pictures the live records point to: foods with their own photo and progress photos. Tombstones and bad paths are skipped. */
export function imageRefs(records: readonly { readonly collection: string; readonly data: unknown; readonly deleted: boolean }[]): readonly { readonly path: string; readonly updatedAt: number }[] {
  const found = new Map<string, number>();
  for (const record of records) {
    if (record.deleted) continue;
    const parsed = record.collection === "foods" ? FoodWithPhoto.safeParse(record.data).data?.photo : record.collection === "progress_photos" ? OwnPhotoRef.safeParse(record.data).data : undefined;
    if (parsed !== undefined && isPhotoPath(parsed.path)) found.set(parsed.path, parsed.updatedAt);
  }
  return [...found].map(([path, updatedAt]) => ({ path, updatedAt })).sort((a, b) => (a.path < b.path ? -1 : 1));
}

// -------------------------------------------------------------------------------------------------------------- export

interface ImageEntry {
  readonly path: string;
  readonly mime: ImageMime;
  readonly bytes: number;
  readonly updatedAt: number;
  readonly sha256: string;
  readonly data: string;
}

/** Everything that is said about the pictures except their bytes, plus the archive checksum, as one text to hash. */
async function manifestOf(archiveChecksum: unknown, entries: readonly unknown[]): Promise<string> {
  const described = entries.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return entry as Json;
    return Object.fromEntries(Object.entries(entry).filter(([key]) => key !== "data")) as Json;
  });
  return `sha256:${await sha256Hex(canonicalJson({ archive: archiveChecksum as Json, images: described }))}`;
}

export interface FullExport {
  readonly text: string;
  /** Pictures written to the file. */
  readonly images: number;
  /** Pictures the records point to but this device does not hold (or holds unreadable): the file does not have them. */
  readonly missing: number;
  readonly imageBytes: number;
  /** Records in the file, as counted by reading the file back. */
  readonly records: number;
}

/** The ordinary backup plus the pictures of the live records that this device holds, read back and checked before it is returned (throws if the file would not restore). */
export async function exportFullBackup(ctx: DataContext, store: ImageStorePort, options?: BackupOptions): Promise<FullExport> {
  const archiveText = await exportBackup(ctx, options);
  const archive = JSON.parse(archiveText) as { checksum: string; records: readonly { collection: string; data: unknown; deleted: boolean }[] };
  const entries: ImageEntry[] = [];
  let missing = 0;
  let imageBytes = 0;
  for (const ref of imageRefs(archive.records)) {
    const image = await store.get(ref.path);
    const mime = image === undefined ? null : sniffImage(image.bytes);
    if (image === undefined || mime === null || image.bytes.length === 0 || image.bytes.length > MAX_PHOTO_BYTES) {
      missing += 1;
      continue;
    }
    entries.push({ path: image.path, mime, bytes: image.bytes.length, updatedAt: image.updatedAt, sha256: await sha256Hex(image.bytes), data: toBase64(image.bytes) });
    imageBytes += image.bytes.length;
  }
  const text = JSON.stringify({
    format: FULL_BACKUP_FORMAT,
    version: FULL_BACKUP_VERSION,
    exportedAt: ctx.now(),
    archive,
    images: entries,
    manifest: await manifestOf(archive.checksum, entries),
  });
  // The file just made is read back with the same reader that will read it on the day it is needed: a file that would not
  // restore is never handed over as a backup.
  const verified = await inspectFullBackup(text);
  if (!verified.ok || verified.value.refused.length > 0 || verified.value.images.length !== entries.length || verified.value.records !== archive.records.length) {
    throw new Error(`the backup file did not pass its own check${verified.ok ? "" : `: ${verified.error.reason}`}`);
  }
  return { text, images: entries.length, missing, imageBytes, records: verified.value.records };
}

// ------------------------------------------------------------------------------------------------------------- preview

const Envelope = z.object({
  format: z.literal(FULL_BACKUP_FORMAT),
  version: z.number().int(),
  exportedAt: z.number().int().nonnegative(),
  archive: z.object({ checksum: z.string() }).loose(),
  images: z.array(z.unknown()).max(MAX_FULL_BACKUP_IMAGES),
  manifest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
});

const EntrySchema = z.object({
  path: z.string(),
  mime: z.enum(MIME_TYPES),
  bytes: z.number().int().min(1).max(MAX_PHOTO_BYTES),
  updatedAt: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  data: z.string(),
});

/** Why one picture was refused. It is said by code and path only: never with the picture. */
export type ImageRefusal = "invalid-entry" | "invalid-path" | "duplicate" | "bad-encoding" | "wrong-size" | "unknown-format" | "format-mismatch" | "hash-mismatch";

export interface RefusedImage {
  /** The path when it is a safe one, otherwise the position in the file (`#3`): a hostile path is never echoed. */
  readonly label: string;
  readonly code: ImageRefusal;
}

/** What a file holds, checked but not applied. Nothing has been written when this exists. */
export interface FullBackupPreview {
  readonly exportedAt: number;
  /** The embedded ordinary backup, as text for `importBackup` / `restoreBackup`. */
  readonly archiveText: string;
  readonly records: number;
  readonly images: readonly ImageBytes[];
  readonly imageBytes: number;
  readonly refused: readonly RefusedImage[];
}

async function checkImage(raw: unknown, index: number, seen: Set<string>): Promise<{ readonly image: ImageBytes } | { readonly refused: RefusedImage }> {
  const label = `#${index + 1}`;
  const entry = EntrySchema.safeParse(raw);
  if (!entry.success) return { refused: { label, code: "invalid-entry" } };
  const { path, mime, bytes: declared, updatedAt, sha256, data } = entry.data;
  if (!isPhotoPath(path)) return { refused: { label, code: "invalid-path" } };
  if (seen.has(path)) return { refused: { label: path, code: "duplicate" } };
  seen.add(path);
  const bytes = fromBase64(data);
  if (bytes === null) return { refused: { label: path, code: "bad-encoding" } };
  if (bytes.length !== declared) return { refused: { label: path, code: "wrong-size" } };
  const real = sniffImage(bytes);
  if (real === null) return { refused: { label: path, code: "unknown-format" } };
  if (real !== mime) return { refused: { label: path, code: "format-mismatch" } };
  if ((await sha256Hex(bytes)) !== sha256) return { refused: { label: path, code: "hash-mismatch" } };
  return { image: { path, mime, bytes, updatedAt } };
}

/**
 * Check a full backup without applying it or writing anything: the one reader, used to look at a file the person chose
 * and to check the file just made. A file that cannot be trusted as a whole (not JSON, wrong format or version, altered
 * list of pictures, damaged archive) is an error; a damaged picture inside a sound file is refused alone and listed in `refused`.
 */
export async function inspectFullBackup(text: string): Promise<Result<FullBackupPreview, FileFailure>> {
  const refuse = (code: FileFailure["code"], reason: string): Result<FullBackupPreview, FileFailure> => err({ code, reason });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return refuse("malformed-json", cause instanceof Error ? cause.message : "not valid JSON");
  }
  if (typeof parsed !== "object" || parsed === null || (parsed as { format?: unknown }).format !== FULL_BACKUP_FORMAT) return refuse("invalid-structure", `not a ${FULL_BACKUP_FORMAT} file`);
  const version = (parsed as { version?: unknown }).version;
  if (version !== FULL_BACKUP_VERSION) return refuse("unsupported-version", `version ${String(version)}, this app reads ${FULL_BACKUP_VERSION}`);
  const envelope = Envelope.safeParse(parsed);
  if (!envelope.success) return refuse("invalid-structure", "the file does not have the structure of a full backup");
  const { archive, images, manifest, exportedAt } = envelope.data;
  if ((await manifestOf(archive.checksum, images)) !== manifest) return refuse("checksum-mismatch", "the list of pictures was altered or damaged after it was written");
  const archiveText = JSON.stringify(archive);
  const rows = await parseBackup(archiveText);
  if (!rows.ok) return rows;

  const seen = new Set<string>();
  const valid: ImageBytes[] = [];
  const refused: RefusedImage[] = [];
  for (const [index, raw] of images.entries()) {
    const checked = await checkImage(raw, index, seen);
    if ("image" in checked) valid.push(checked.image);
    else refused.push(checked.refused);
  }
  return ok({ exportedAt, archiveText, records: rows.value.records.length, images: valid, imageBytes: valid.reduce((sum, image) => sum + image.bytes.length, 0), refused });
}

/**
 * `inspectFullBackup`, and a file that cannot be trusted as a whole is noted in the quarantine by its size only (the
 * pictures are not kept: the user still has the file itself).
 */
export async function previewFullBackup(ctx: DataContext, text: string): Promise<Result<FullBackupPreview, BackupError>> {
  const checked = await inspectFullBackup(text);
  if (checked.ok) return checked;
  const entry = quarantineEntry(ctx, "backup", checked.error.code, checked.error.reason, { kind: FULL_BACKUP_FORMAT, characters: text.length });
  await ctx.store.quarantine([entry]);
  return err({ ...checked.error, quarantineId: entry.id });
}

// ------------------------------------------------------------------------------------------------------------- restore

export interface ImagesSummary {
  /** Pictures written to this device. */
  readonly added: number;
  /** Pictures that this device already holds in the same or a newer version: left as they are. */
  readonly kept: number;
  readonly refused: number;
}

export type FullRestoreSummary =
  | { readonly mode: "merge"; readonly records: ImportSummary; readonly images: ImagesSummary }
  | { readonly mode: "replace"; readonly records: RestoreSummary; readonly images: ImagesSummary };

/**
 * Apply a checked file: the records exactly as an ordinary backup (merge by stamp, or replace with a restore point), then
 * the pictures. A picture is written only when the device has none or an older one; a newer local one is never overwritten.
 * Refused pictures are noted in the quarantine by path and code.
 */
export async function restoreFullBackup(ctx: DataContext, preview: FullBackupPreview, store: ImageStorePort, mode: "merge" | "replace", options?: BackupOptions): Promise<Result<FullRestoreSummary, BackupError>> {
  if (mode === "merge") {
    const records = await importBackup(ctx, preview.archiveText, options);
    return records.ok ? ok({ mode, records: records.value, images: await applyImages(ctx, preview, store) }) : records;
  }
  const records = await restoreBackup(ctx, preview.archiveText, options);
  return records.ok ? ok({ mode, records: records.value, images: await applyImages(ctx, preview, store) }) : records;
}

async function applyImages(ctx: DataContext, preview: FullBackupPreview, store: ImageStorePort): Promise<ImagesSummary> {
  let added = 0;
  let kept = 0;
  for (const image of preview.images) {
    const current = await store.get(image.path);
    if (current !== undefined && current.updatedAt >= image.updatedAt) {
      kept += 1;
      continue;
    }
    await store.put(image);
    added += 1;
  }
  if (preview.refused.length > 0) {
    await ctx.store.quarantine(preview.refused.map((r) => quarantineEntry(ctx, "backup", "invalid-record", `image ${r.label}: ${r.code}`, { kind: "image", path: r.label, code: r.code })));
  }
  return { added, kept, refused: preview.refused.length };
}
