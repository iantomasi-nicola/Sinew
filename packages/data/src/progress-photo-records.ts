import { z } from "zod";
import { createProgressPhoto, isIsoDate, PHOTO_VIEWS, type ProgressPhoto, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for progress photos (`progress_photos`): one record per picture, holding only its description.
 * The thumbnail itself stays out of the records (device storage and the private photo bucket, ADR 0009).
 */
export const ProgressPhotoDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  view: z.enum(PHOTO_VIEWS),
  path: z.string(),
  bytes: z.number(),
  updatedAt: z.number(),
});

export function progressPhotoToData(p: ProgressPhoto): Json {
  return { id: p.id, day: p.day, view: p.view, path: p.path, bytes: p.bytes, updatedAt: p.updatedAt };
}

export function progressPhotoFromData(data: unknown): Result<ProgressPhoto, string> {
  const parsed = parseWith(ProgressPhotoDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  if (!isIsoDate(raw.day)) return fail("day", "not a real calendar date (YYYY-MM-DD)");
  const made = createProgressPhoto({ id: raw.id, day: raw.day, view: raw.view, path: raw.path, bytes: raw.bytes, updatedAt: raw.updatedAt });
  return made.ok ? made : fail("progress photo", made.error);
}

export const PROGRESS_PHOTO_COLLECTION_SCHEMAS: CollectionSchemas = {
  progress_photos: viaFactory(progressPhotoFromData),
};
