import { legacyRecordId, progressPhotoToData, putRecord, type DataContext, type LegacyPhotoSource } from "@sinew/data";
import { createProgressPhoto, err, ok, PROGRESS_PHOTO_FOLDER, type Result } from "@sinew/domain";
import type { PhotoService } from "../foods/photo/service";
import { contentPath } from "../foods/photo/content";
import { thumbnailFromFile, type ThumbnailProblem } from "../foods/photo/resize";

/*
  Progress photos from the backup become thumbnails on this device (the same place and queue as the photos of foods, so they
  reach the private cloud folder of the account when there is a connection) plus a small `progress_photos` record each.
  The image never goes into a record, a log or the report. Re-running is safe: a photo that already has its record is left
  alone (even if the person deleted it: their decision stands), and one that failed is tried again.
*/

export type PhotoFailure = "unreadable" | "too-big" | "write";

export interface PhotoOutcome {
  readonly created: number;
  /** Already imported before (same day and view). */
  readonly already: number;
  /** Imported before and deleted in Sinew since: left deleted. */
  readonly deleted: number;
  readonly failed: readonly { readonly id: string; readonly day: string; readonly view: string; readonly reason: PhotoFailure }[];
}

export type MakeThumbnail = (image: Blob) => Promise<Result<Blob, ThumbnailProblem>>;

export interface PhotoDeps {
  readonly service: PhotoService;
  readonly thumbnail?: MakeThumbnail;
  readonly dryRun?: boolean;
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number) => void;
}

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The bytes of a `data:` URL, or `null` when it is not valid base64. */
export function blobFromDataUrl(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return null;
  const type = /^data:([^;,]+)/.exec(dataUrl.slice(0, comma))?.[1] ?? "application/octet-stream";
  try {
    const text = atob(dataUrl.slice(comma + 1).replace(/\s/g, ""));
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
    return new Blob([bytes], { type });
  } catch {
    return null;
  }
}

export async function applyPhotos(ctx: DataContext, photos: readonly LegacyPhotoSource[], deps: PhotoDeps): Promise<PhotoOutcome> {
  const thumbnail = deps.thumbnail ?? thumbnailFromFile;
  let created = 0;
  let already = 0;
  let deleted = 0;
  const failed: { id: string; day: string; view: string; reason: PhotoFailure }[] = [];
  let done = 0;
  for (const photo of photos) {
    if (deps.signal?.aborted === true) break;
    const key = { collection: "progress_photos", id: photo.id };
    const existing = await ctx.store.get(key);
    if (existing !== undefined) {
      if (existing.deleted) deleted += 1;
      else already += 1;
    } else if (deps.dryRun === true) {
      created += 1;
    } else {
      const result = await importOne(ctx, photo, deps.service, thumbnail);
      if (result.ok) created += 1;
      else failed.push({ id: photo.id, day: photo.day, view: photo.view, reason: result.error });
    }
    done += 1;
    deps.onProgress?.(done, photos.length);
    await breathe();
  }
  if (deps.dryRun !== true && failed.length > 0) {
    // Kept in the quarantine with a one-line reason and NO image, under a stable id: running again does not add them twice.
    await ctx.store.quarantine(
      failed.map((f) => ({
        id: legacyRecordId("photo_quarantine", f.id),
        source: "backup" as const,
        code: "invalid-record" as const,
        reason: `old Engine progress photo ${f.day} (${f.view}): ${f.reason === "unreadable" ? "the image could not be read (not a picture, or a format this browser cannot open)" : f.reason === "too-big" ? "the picture cannot be made small enough" : "the record could not be written"}`,
        payload: { day: f.day, view: f.view, reason: f.reason },
        quarantinedAt: ctx.now(),
      })),
    );
  }
  return { created, already, deleted, failed };
}

async function importOne(ctx: DataContext, photo: LegacyPhotoSource, service: PhotoService, thumbnail: MakeThumbnail): Promise<Result<true, PhotoFailure>> {
  const image = blobFromDataUrl(photo.dataUrl);
  if (image === null || image.size === 0) return err("unreadable");
  const small = await thumbnail(image);
  if (!small.ok) return err(small.error);
  const updatedAt = ctx.now();
  const path = await contentPath(PROGRESS_PHOTO_FOLDER, small.value);
  const made = createProgressPhoto({ id: photo.id, day: photo.day, view: photo.view, path, bytes: small.value.size, updatedAt });
  if (!made.ok) return err("write");
  await service.stage({ path, updatedAt }, small.value);
  const written = await putRecord(ctx, { collection: "progress_photos", id: photo.id }, progressPhotoToData(made.value));
  return written.ok ? ok(true) : err("write");
}
