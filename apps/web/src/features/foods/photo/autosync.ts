import type { AppRuntime } from "../../../data/types";
import { photoServiceOf } from "./browser";
import type { PhotoService } from "./service";

/** While the app is open and visible, retries that became due are looked at this often. */
export const PHOTO_TICK_MS = 60_000;

const AFTER_WRITE_MS = 500;

/**
 * Keeps the photos of this device and of the cloud the same while the app is open, whatever screen is shown: after each
 * local write and each sync of the records, when the network or the screen comes back, and every minute. The service decides what there is to
 * do (usually nothing). It loads on demand after the first paint. Returns the function that stops it.
 */
export function startPhotoSync(runtime: AppRuntime, service: PhotoService = photoServiceOf(runtime)): () => void {
  const visible = (): void => {
    if (document.visibilityState !== "hidden") void service.sync();
  };
  let seen = "";
  const stop = runtime.sync.subscribe(() => {
    // Only what matters to the photos: who is signed in and linked, and whether a run of the engine ended.
    const { auth, link, engine, lastSyncedAt } = runtime.sync.getSnapshot();
    if (engine?.state === "syncing") return;
    const now = [auth, link, engine?.state, lastSyncedAt].join(" ");
    if (now === seen) return;
    seen = now;
    void service.sync();
  });
  // A photo leaves once its record is written: look right after the writes, not only when the records have been sent.
  let soon: ReturnType<typeof setTimeout> | undefined;
  const stopWrites = runtime.data.store.onLocalWrite(() => {
    clearTimeout(soon);
    soon = setTimeout(() => void service.sync(), AFTER_WRITE_MS);
  });
  void service.sync();
  const timer = setInterval(visible, PHOTO_TICK_MS);
  window.addEventListener("online", visible);
  document.addEventListener("visibilitychange", visible);
  return () => {
    stop();
    stopWrites();
    clearTimeout(soon);
    clearInterval(timer);
    window.removeEventListener("online", visible);
    document.removeEventListener("visibilitychange", visible);
  };
}
