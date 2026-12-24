import { erasePendingPhotos } from "../features/foods/capture/pending";
import type { PhotoLocal } from "../features/foods/photo/local";
import type { AppRuntime } from "./types";

/** Everything the app writes in localStorage starts with this: settings, drafts, the session of the account, the identity of the device. */
const PREFIX = "sinew";

/**
 * Leaves this device as if Sinew had never been used on it: account session, records, keys, quarantine, restore points,
 * pictures, drafts and settings. The cloud copy and the other devices are not touched. The caller starts the page again
 * afterwards, because what is on the screen still holds the old data. A failure of the archive or of the pictures is thrown:
 * nobody should believe the device is clean when it is not.
 */
export async function eraseDevice(runtime: AppRuntime, photos: PhotoLocal): Promise<void> {
  // Without the network the server is not told, but the session is removed from here all the same (below).
  await runtime.sync.signOut().catch(() => undefined);
  runtime.sync.dispose();
  await runtime.data.store.eraseAll();
  await photos.eraseAll();
  if (typeof indexedDB !== "undefined") await erasePendingPhotos();
  for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
}
