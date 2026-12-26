import { photoTakenOn, putRecord, progressPhotoToData, removeRecord } from "@sinew/data";
import { createProgressPhoto, err, ok, PROGRESS_PHOTO_FOLDER, type IsoDate, type PhotoView, type ProgressPhoto, type Result } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { contentPath } from "../../foods/photo/content";
import { thumbnailFromFile, type ThumbnailProblem } from "../../foods/photo/resize";
import type { PhotoService } from "../../foods/photo/service";
import { todayIso } from "../../checkin/format";
import { PROGRESS_PHOTOS } from "./group";

export type AddProblem = ThumbnailProblem | "write";

/** What adding a photo did: the new photo, and the older ones of the same day and view it replaced (one photo per day and view). */
export interface Added {
  readonly photo: ProgressPhoto;
  readonly replaced: readonly Deleted[];
}

/**
 * The day a picture was taken: the EXIF date of a JPEG (the camera's own clock), else the day of the file, in the person's time zone; never a
 * day after `today`. Only the first bytes are read: EXIF sits at the start of the file.
 */
export async function pictureDay(file: Blob & { readonly lastModified?: number }, today: IsoDate): Promise<IsoDate> {
  const head = new Uint8Array(await file.slice(0, EXIF_HEAD_BYTES).arrayBuffer());
  const taken = photoTakenOn(head);
  if (taken !== null) return taken <= today ? taken : today;
  if (file.lastModified === undefined) return today;
  const modified = todayIso(file.lastModified);
  return modified <= today ? modified : today;
}

/** EXIF is in the first segments of a JPEG; 128 KB is far past any real header and far below a photo. */
const EXIF_HEAD_BYTES = 131_072;

/**
 * A picture the person chose becomes a thumbnail (the same function and the same limits as the photos of foods: 256 KB,
 * 512 px), kept on the device and queued for the private folder, plus one small record holding only its description.
 * One photo per day and view (the rule of the old Engine): a new one takes the place of the older ones, which are deleted like any
 * other photo, so «Undo» brings them back.
 */
export async function addPhoto(
  runtime: AppRuntime,
  service: PhotoService | null,
  input: { readonly file: Blob; readonly day: IsoDate; readonly view: PhotoView; readonly existing: readonly ProgressPhoto[] },
): Promise<Result<Added, AddProblem>> {
  if (service === null) return err("write");
  const small = await thumbnailFromFile(input.file);
  if (!small.ok) return small;
  const { ctx } = runtime.data;
  const id = ctx.newId();
  const updatedAt = ctx.now();
  const made = createProgressPhoto({ id, day: input.day, view: input.view, path: await contentPath(PROGRESS_PHOTO_FOLDER, small.value), bytes: small.value.size, updatedAt });
  if (!made.ok) return err("write");
  await service.stage({ path: made.value.path, updatedAt }, small.value);
  const written = await putRecord(ctx, { collection: PROGRESS_PHOTOS, id }, progressPhotoToData(made.value));
  if (!written.ok) return err("write");
  const replaced: Deleted[] = [];
  for (const old of input.existing.filter((p) => p.day === input.day && p.view === input.view && p.id !== id)) {
    const gone = await deletePhoto(runtime, service, old);
    if (gone !== "failed") replaced.push(gone);
  }
  return ok({ photo: made.value, replaced });
}

/** Takes an added photo back: it is deleted and the ones it replaced come back with their pictures. */
export async function undoAdd(runtime: AppRuntime, service: PhotoService | null, added: Added): Promise<boolean> {
  const gone = await deletePhoto(runtime, service, added.photo);
  if (gone === "failed") return false;
  let all = true;
  for (const old of added.replaced) all = (await restorePhoto(runtime, old)) && all;
  return all;
}

/** What changing the day or view of a saved photo did: the record before, and the photo of the same day and view it replaced, if any. */
export interface Moved {
  readonly before: ProgressPhoto;
  readonly replaced: readonly Deleted[];
}

/**
 * Changes the day or the view of a saved photo (the picture stays). One photo per day and view: if the new place is taken, that photo
 * is deleted like any other (Undo brings it back).
 */
export async function movePhoto(
  runtime: AppRuntime,
  service: PhotoService | null,
  photo: ProgressPhoto,
  to: { readonly day: IsoDate; readonly view: PhotoView },
  existing: readonly ProgressPhoto[],
): Promise<Result<Moved, "write">> {
  const made = createProgressPhoto({ id: photo.id, day: to.day, view: to.view, path: photo.path, bytes: photo.bytes, updatedAt: photo.updatedAt });
  if (!made.ok) return err("write");
  const written = await putRecord(runtime.data.ctx, { collection: PROGRESS_PHOTOS, id: photo.id }, progressPhotoToData(made.value));
  if (!written.ok) return err("write");
  const replaced: Deleted[] = [];
  for (const old of existing.filter((p) => p.id !== photo.id && p.day === to.day && p.view === to.view)) {
    const gone = await deletePhoto(runtime, service, old);
    if (gone !== "failed") replaced.push(gone);
  }
  return ok({ before: photo, replaced });
}

/** Puts a moved photo back where it was, and the one it replaced. */
export async function undoMove(runtime: AppRuntime, moved: Moved): Promise<boolean> {
  const back = await putRecord(runtime.data.ctx, { collection: PROGRESS_PHOTOS, id: moved.before.id }, progressPhotoToData(moved.before));
  let all = back.ok;
  for (const old of moved.replaced) all = (await restorePhoto(runtime, old)) && all;
  return all;
}

/** What is needed to bring a deleted photo back. */
export interface Deleted {
  readonly photo: ProgressPhoto;
  readonly service: PhotoService | null;
}

/** Deletes by tombstone; the thumbnail leaves the private folder only after a grace period, so «Undo» brings it back with its picture. */
export async function deletePhoto(runtime: AppRuntime, service: PhotoService | null, photo: ProgressPhoto): Promise<Deleted | "failed"> {
  const removed = await removeRecord(runtime.data.ctx, { collection: PROGRESS_PHOTOS, id: photo.id });
  if (!removed.ok) return "failed";
  await service?.discard(photo.path);
  return { photo, service };
}

export async function restorePhoto(runtime: AppRuntime, deleted: Deleted): Promise<boolean> {
  const written = await putRecord(runtime.data.ctx, { collection: PROGRESS_PHOTOS, id: deleted.photo.id }, progressPhotoToData(deleted.photo));
  if (!written.ok) return false;
  await deleted.service?.cancelDiscard(deleted.photo.path);
  return true;
}
