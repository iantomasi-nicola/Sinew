import { imageRefs } from "@sinew/data";
import type { AppRuntime } from "../../../data/types";
import { createBrowserPhotoLocal, type PhotoLocal } from "./local";
import { createPhotoService, type PhotoService } from "./service";

/* The photo service of the browser, made once per runtime: the device's database, the account's storage, the real clock. */

let sharedLocal: PhotoLocal | null = null;

/** The device's photo database, opened once and shared by the photo service and the full backup. */
export function sharedPhotoLocal(): PhotoLocal {
  sharedLocal ??= createBrowserPhotoLocal();
  return sharedLocal;
}

const services = new WeakMap<AppRuntime, PhotoService>();

/** The signed address opens a private picture: neither the address nor the picture may stay in the browser's HTTP cache (the photo database keeps the picture). */
export async function downloadPhoto(url: string): Promise<Blob | null> {
  const response = await fetch(url, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
  return response.ok ? response.blob() : null;
}

/** The photos the live records of the archive show. */
export async function photoReferences(runtime: AppRuntime): Promise<ReadonlyMap<string, number>> {
  const { store } = runtime.data;
  const records = await Promise.all([store.list("foods"), store.list("progress_photos")]);
  return new Map(imageRefs(records.flat()).map(({ path, updatedAt }) => [path, updatedAt]));
}

const savesData = (): boolean => (navigator as Navigator & { readonly connection?: { readonly saveData?: boolean } }).connection?.saveData === true;

/** Below this much room the device's space is left to the records. */
const ROOM_FOR_AHEAD_BYTES = 100_000_000;

/** Whether photos nobody has asked for yet may be downloaded: not while saving data, not on a device short of space. */
export async function mayFetchAhead(): Promise<boolean> {
  if (savesData()) return false;
  const { quota, usage } = await (navigator.storage?.estimate?.() ?? Promise.resolve<StorageEstimate>({})).catch((): StorageEstimate => ({}));
  return quota === undefined || usage === undefined || quota - usage >= ROOM_FOR_AHEAD_BYTES;
}

export function photoServiceOf(runtime: AppRuntime): PhotoService {
  let service = services.get(runtime);
  if (service === undefined) {
    service = createPhotoService({
      local: sharedPhotoLocal(),
      session: () => runtime.sync.storageSession(),
      references: () => photoReferences(runtime),
      now: () => Date.now(),
      download: downloadPhoto,
      objectUrl: (blob) => URL.createObjectURL(blob),
      mayFetchAhead,
    });
    services.set(runtime, service);
  }
  return service;
}
