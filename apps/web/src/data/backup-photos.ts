import type { PhotoLocal } from "../features/foods/photo/local";
import type { PhotoRef, PhotoService } from "../features/foods/photo/service";

/**
 * Before a full backup: the pictures the records show that this device does not hold (kept only in the cloud) are fetched through the photo
 * service, which stores them on the device like any picture shown on screen (SNW-1022). Without an answer from the cloud (signed out,
 * offline, an object gone) the picture stays missing and the backup counts it; nothing is invented and nothing fails.
 */
export async function fetchCloudOnlyPhotos(
  references: ReadonlyMap<string, number>,
  local: Pick<PhotoLocal, "getBlob">,
  service: Pick<PhotoService, "resolve">,
  release: (address: string) => void,
): Promise<number> {
  let fetched = 0;
  for (const [path, updatedAt] of references) {
    if ((await local.getBlob(path)) !== undefined) continue;
    const ref: PhotoRef = { path, updatedAt };
    const address = await service.resolve(ref).catch((): null => null);
    if (address === null) continue;
    release(address);
    if ((await local.getBlob(path)) !== undefined) fetched += 1;
  }
  return fetched;
}
