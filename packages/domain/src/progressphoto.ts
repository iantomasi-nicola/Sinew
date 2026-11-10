import { isIsoDate, type IsoDate } from "./calendar";
import { isPhotoPath, MAX_PHOTO_BYTES } from "./food";
import { err, ok, type Result } from "./result";

/**
 * A progress photo: WHICH picture (day and view) and WHERE its thumbnail is kept. The image itself never enters the
 * record, the backup or the sync (same rule as the photos of foods, ADR 0009): only this small description does.
 * Nothing here reads a picture: no body estimate, no comparison.
 */

/** The three views the old Engine's progress photos had, plus a catch-all for a photo whose view is not known. */
export const PHOTO_VIEWS = ["front", "side", "back", "other"] as const;
export type PhotoView = (typeof PHOTO_VIEWS)[number];

export const isPhotoView = (value: unknown): value is PhotoView => typeof value === "string" && (PHOTO_VIEWS as readonly string[]).includes(value);

/** Every progress thumbnail lives under this folder of the photo storage. */
export const PROGRESS_PHOTO_FOLDER = "progress";

export type ProgressPhotoError = "invalid-id" | "invalid-day" | "invalid-view" | "invalid-photo";

export type ProgressPhoto = Readonly<{
  id: string;
  day: IsoDate;
  view: PhotoView;
  /** Relative storage path of the thumbnail, always inside `progress/`. */
  path: string;
  /** Size of the thumbnail in bytes, 1 to 262144. */
  bytes: number;
  /** When the thumbnail was made, epoch milliseconds. */
  updatedAt: number;
}>;

export type ProgressPhotoInput = Readonly<{ id: string; day: IsoDate; view: PhotoView; path: string; bytes: number; updatedAt: number }>;

export function createProgressPhoto(input: ProgressPhotoInput): Result<ProgressPhoto, ProgressPhotoError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  if (!isPhotoView(input.view)) return err("invalid-view");
  if (!isPhotoPath(input.path) || !input.path.startsWith(`${PROGRESS_PHOTO_FOLDER}/`)) return err("invalid-photo");
  if (!Number.isInteger(input.bytes) || input.bytes < 1 || input.bytes > MAX_PHOTO_BYTES) return err("invalid-photo");
  if (!Number.isSafeInteger(input.updatedAt) || input.updatedAt < 0) return err("invalid-photo");
  return ok(Object.freeze({ id: input.id, day: input.day, view: input.view, path: input.path, bytes: input.bytes, updatedAt: input.updatedAt }));
}
