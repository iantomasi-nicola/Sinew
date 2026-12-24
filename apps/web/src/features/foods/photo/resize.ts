import { withoutMetadata } from "@sinew/data";
import { err, MAX_PHOTO_BYTES, ok, type Result } from "@sinew/domain";
import { MAX_PHOTO_FILE_BYTES } from "../../../net/file-limits";

/*
  A photo the person took becomes a thumbnail on the device: at most 256 KB (the domain's limit, which the bucket also
  enforces), WebP when the browser can write it and JPEG otherwise. The photo is never sent anywhere else, and a photo
  read by the AI is a different thing that is never kept (SNW-347).
*/

export const THUMB_SIDES = [512, 384, 256, 192, 128] as const;
export const THUMB_QUALITIES = [0.82, 0.68, 0.52, 0.38] as const;

export type ThumbnailProblem = "unreadable" | "too-big";
export type ThumbnailType = "image/webp" | "image/jpeg";

/** Writes the picture at the longest side `side` and quality `quality`; `null` when it cannot. */
export type Encode = (side: number, quality: number) => Promise<Blob | null>;

/** The first combination, from the largest and best, whose result fits in `maxBytes`. */
export async function shrinkToLimit(encode: Encode, maxBytes: number = MAX_PHOTO_BYTES): Promise<Result<Blob, ThumbnailProblem>> {
  let wrote = false;
  for (const side of THUMB_SIDES) {
    for (const quality of THUMB_QUALITIES) {
      const blob = await encode(side, quality);
      if (blob === null) continue;
      wrote = true;
      if (blob.size > 0 && blob.size <= maxBytes) return ok(blob);
    }
  }
  return err(wrote ? "too-big" : "unreadable");
}

export const extensionOf = (type: string): "webp" | "jpg" => (type === "image/webp" ? "webp" : "jpg");

const isThumbnailType = (type: string): type is ThumbnailType => type === "image/webp" || type === "image/jpeg";

function toBlob(canvas: HTMLCanvasElement, type: ThumbnailType, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** Some browsers write an EXIF block of their own into a canvas picture: taken off here, so the picture is final before it is named and measured. */
async function clean(picture: Blob): Promise<Blob | null> {
  const bytes = withoutMetadata(new Uint8Array(await picture.arrayBuffer()));
  return bytes === null ? null : new Blob([bytes as BlobPart], { type: picture.type });
}

/** The browser side: decode (honouring the camera's rotation), scale, encode. */
export async function thumbnailFromFile(file: Blob): Promise<Result<Blob, ThumbnailProblem>> {
  if (file.size > MAX_PHOTO_FILE_BYTES) return err("unreadable");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return err("unreadable");
  }
  try {
    const encode: Encode = async (side, quality) => {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // A browser that cannot write WebP answers with PNG: ask for JPEG then, and never accept anything else.
      const webp = await toBlob(canvas, "image/webp", quality);
      if (webp !== null && isThumbnailType(webp.type)) return clean(webp);
      const jpeg = await toBlob(canvas, "image/jpeg", quality);
      return jpeg !== null && isThumbnailType(jpeg.type) ? clean(jpeg) : null;
    };
    return await shrinkToLimit(encode);
  } finally {
    bitmap.close();
  }
}
