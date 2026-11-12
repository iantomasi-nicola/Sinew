import { sniffImage, type ImageStorePort } from "@sinew/data";
import type { PhotoLocal } from "./local";
import type { PhotoService } from "./service";

/**
 * The thumbnails this device holds, as the full backup sees them (ADR 0010). Reading goes to the device's database; writing
 * goes through the photo service when there is one, so a restored picture is also queued for the cloud like a new photo.
 */
export function createImageStore(local: PhotoLocal, service: PhotoService | null): ImageStorePort {
  return {
    async get(path) {
      const cached = await local.getBlob(path);
      if (cached === undefined) return undefined;
      const bytes = new Uint8Array(await cached.blob.arrayBuffer());
      const mime = sniffImage(bytes);
      return mime === null ? undefined : { path, mime, bytes, updatedAt: cached.updatedAt };
    },
    async put(image) {
      const blob = new Blob([image.bytes as BlobPart], { type: image.mime });
      if (service !== null) await service.stage({ path: image.path, updatedAt: image.updatedAt }, blob);
      else await local.putBlob({ path: image.path, blob, updatedAt: image.updatedAt });
    },
  };
}
