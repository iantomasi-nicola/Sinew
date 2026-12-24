import { sha256Hex, sniffImage, withoutMetadata } from "@sinew/data";
import { MAX_PHOTO_BYTES } from "@sinew/domain";
import { extensionOf } from "./resize";

/*
  A photo is named after its content: `<folder>/<sha-256>.webp`. A name can then never mean two pictures, so two devices
  that change the same photo offline never overwrite each other (the records decide which one is shown), and the same
  picture chosen twice is stored once. Photos saved before this rule keep the name of their food or record.
*/

/** The folder of the photos of foods; progress photos have their own (`PROGRESS_PHOTO_FOLDER`). */
export const FOOD_PHOTO_FOLDER = "foods";

const CONTENT_PATH = /(?:^|\/)([0-9a-f]{64})\.(?:webp|jpg)$/;

export async function contentPath(folder: string, picture: Blob): Promise<string> {
  return `${folder}/${await sha256Hex(new Uint8Array(await picture.arrayBuffer()))}.${extensionOf(picture.type)}`;
}

/** The hash a path promises, or `null` for a path from before the rule. */
export const hashOfPath = (path: string): string | null => CONTENT_PATH.exec(path)?.[1] ?? null;

/**
 * The picture as it may travel in either direction: a real WebP or JPEG of at most 256 KB, without metadata, and exactly
 * the content its path promises. `null` when it is not.
 */
export async function trustedPicture(path: string, picture: Blob): Promise<Blob | null> {
  if (picture.size === 0 || picture.size > MAX_PHOTO_BYTES) return null;
  const bytes = withoutMetadata(new Uint8Array(await picture.arrayBuffer()));
  const type = bytes === null ? null : sniffImage(bytes);
  if (bytes === null || type === null) return null;
  const promised = hashOfPath(path);
  if (promised !== null && (await sha256Hex(bytes)) !== promised) return null;
  return new Blob([bytes as BlobPart], { type });
}
