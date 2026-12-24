import { putRecord, progressPhotoToData, removeRecord } from "@sinew/data";
import { createProgressPhoto, err, ok, PROGRESS_PHOTO_FOLDER, type IsoDate, type PhotoView, type ProgressPhoto, type Result } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";
import { contentPath } from "../../foods/photo/content";
import { thumbnailFromFile, type ThumbnailProblem } from "../../foods/photo/resize";
import type { PhotoService } from "../../foods/photo/service";
import { PROGRESS_PHOTOS } from "./group";

export type AddProblem = ThumbnailProblem | "write";

/**
 * A picture the person chose becomes a thumbnail (the same function and the same limits as the photos of foods: 256 KB,
 * 512 px), kept on the device and queued for the private folder, plus one small record holding only its description.
 */
export async function addPhoto(runtime: AppRuntime, service: PhotoService | null, input: { readonly file: Blob; readonly day: IsoDate; readonly view: PhotoView }): Promise<Result<ProgressPhoto, AddProblem>> {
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
  return written.ok ? ok(made.value) : err("write");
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
