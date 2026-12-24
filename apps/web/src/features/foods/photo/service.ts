import type { StorageFailure, StorageSession } from "../../../sync/storage";
import type { CachedPhoto, PhotoJob, PhotoLocal } from "./local";

/*
  Product photos in the cloud (ADR 0009), from the device's side:
    - a thumbnail the person chose is kept on the device first and sent when there is a connection (a retryable queue);
    - a photo that is only in the cloud is fetched through a short-lived signed address, once, and kept on the device;
    - the address is never stored or shown, the bucket is private, the object is `<account id>/<Food.photo.path>`.
  The account's storage, the clock and the fetching of a picture arrive as dependencies: the tests hand in fakes.
*/

export const PHOTO_BUCKET = "food-photos";
/** How long a signed address lives: long enough to download one thumbnail, short enough to be useless afterwards. */
export const SIGNED_URL_SECONDS = 120;
/** A deleted food's photo is removed from the cloud only after this long, so that «Undo» can bring the food back with its picture. */
export const REMOVE_GRACE_MS = 60 * 60 * 1000;

export type PhotoFailure = "offline" | "too-big" | "bad-type" | "denied" | "unknown";

/** `offline` when the request got no answer; the two refusals of the service that retrying cannot fix; `denied` for a session the service does not accept. */
export function classifyFailure(failure: StorageFailure | null | undefined): PhotoFailure {
  if (failure === null || failure === undefined) return "unknown";
  const status = failure.status ?? (failure.statusCode === undefined ? Number.NaN : Number(failure.statusCode));
  if (Number.isNaN(status)) return "offline";
  if (status === 413) return "too-big";
  if (status === 415) return "bad-type";
  if (status === 401 || status === 403) return "denied";
  return "unknown";
}

export interface PhotoStatus {
  /** Things still to tell the cloud (uploads and removals). */
  readonly pending: number;
  /** An account is signed in, so what is pending will really be sent. Without one the app is local-only and nothing is expected to leave. */
  readonly signedIn: boolean;
  /** Photos the cloud refused for good (too big, wrong type): they stay on this device. */
  readonly rejected: readonly { readonly path: string; readonly reason: "too-big" | "bad-type" }[];
}

export interface PhotoServiceDeps {
  readonly local: PhotoLocal;
  /** The signed-in account's storage, or `null` (signed out, local-only): nothing is lost, the queue waits. */
  readonly session: () => StorageSession | null;
  readonly now: () => number;
  /** Downloads the picture behind a signed address. */
  readonly download: (url: string) => Promise<Blob | null>;
  /** An address for a blob the page can show (`URL.createObjectURL`). */
  readonly objectUrl: (blob: Blob) => string;
}

export interface PhotoRef {
  readonly path: string;
  readonly updatedAt: number;
}

export interface FreedCache {
  readonly count: number;
  readonly bytes: number;
}

export interface PhotoService {
  /** Keep the thumbnail on this device and queue its upload. */
  stage(photo: PhotoRef, blob: Blob): Promise<void>;
  /** Queue the removal of the object (after a grace period); the local copy stays until then. */
  discard(path: string): Promise<void>;
  /** The food came back (Undo): the queued removal is dropped. */
  cancelDiscard(path: string): Promise<void>;
  /** Send what is due. Safe to call at any time and from many places: one run at a time. */
  flush(): Promise<void>;
  /** An address to show the picture: the local copy, or one fetched from the cloud and then kept. `null` when it cannot be had now. */
  resolve(photo: PhotoRef): Promise<string | null>;
  /**
   * Free space on the device: delete the local copy of every photo the cloud already holds (signed in, nothing waiting for
   * it, not refused by the cloud). They are fetched again when shown. Nothing happens signed out: the device holds the only copy.
   */
  freeCache(): Promise<FreedCache>;
  status(): PhotoStatus;
  subscribe(listener: () => void): () => void;
}

const BACKOFF_STEP_MS = 30_000;

export function createPhotoService(deps: PhotoServiceDeps): PhotoService {
  const listeners = new Set<() => void>();
  const rejected = new Map<string, "too-big" | "bad-type">();
  const shown = new Map<string, string>();
  const inFlight = new Map<string, Promise<string | null>>();
  let pending = 0;
  let running: Promise<void> | null = null;
  let again = false;
  let snapshot: PhotoStatus = { pending: 0, signedIn: false, rejected: [] };

  function publish(): void {
    snapshot = { pending, signedIn: deps.session() !== null, rejected: [...rejected].map(([path, reason]) => ({ path, reason })) };
    for (const listener of listeners) listener();
  }

  async function refreshPending(): Promise<void> {
    pending = (await deps.local.jobs()).length;
    publish();
  }

  async function runJob(job: PhotoJob, session: StorageSession): Promise<PhotoFailure | "done" | "skipped"> {
    const bucket = session.storage.from(PHOTO_BUCKET);
    const object = `${session.userId}/${job.path}`;
    if (job.kind === "remove") {
      const { error } = await bucket.remove([object]);
      if (error !== null) return classifyFailure(error);
      await deps.local.deleteBlob(job.path);
      return "done";
    }
    const cached = await deps.local.getBlob(job.path);
    if (cached === undefined) return "skipped";
    const { error } = await bucket.upload(object, cached.blob, { contentType: cached.blob.type, upsert: true });
    return error === null ? "done" : classifyFailure(error);
  }

  async function run(): Promise<void> {
    const now = deps.now();
    const due = (await deps.local.jobs()).filter((job) => job.notBefore <= now);
    for (const job of due) {
      const session = deps.session();
      if (session === null) break;
      let outcome: PhotoFailure | "done" | "skipped";
      try {
        outcome = await runJob(job, session);
      } catch {
        outcome = "offline";
      }
      if (outcome === "done" || outcome === "skipped") {
        await deps.local.deleteJob(job.path);
        rejected.delete(job.path);
      } else if (outcome === "too-big" || outcome === "bad-type") {
        // Retrying cannot help: the picture stays on this device, the screen says so.
        await deps.local.deleteJob(job.path);
        rejected.set(job.path, outcome);
      } else if (outcome === "offline") {
        break;
      } else {
        const attempts = job.attempts + 1;
        await deps.local.putJob({ ...job, attempts, notBefore: deps.now() + attempts * BACKOFF_STEP_MS });
      }
    }
    await refreshPending();
  }

  async function fetchFromCloud(photo: PhotoRef): Promise<string | null> {
    const session = deps.session();
    if (session === null) return null;
    try {
      const { data, error } = await session.storage.from(PHOTO_BUCKET).createSignedUrl(`${session.userId}/${photo.path}`, SIGNED_URL_SECONDS);
      if (error !== null || data === null) return null;
      const blob = await deps.download(data.signedUrl);
      if (blob === null) return null;
      const entry: CachedPhoto = { path: photo.path, blob, updatedAt: photo.updatedAt };
      await deps.local.putBlob(entry);
      return deps.objectUrl(blob);
    } catch {
      return null;
    }
  }

  // A call that arrives while a run is going asks for one more pass, so a job queued meanwhile is never missed.
  function flush(): Promise<void> {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await run();
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    async stage(photo, blob) {
      await deps.local.putBlob({ path: photo.path, blob, updatedAt: photo.updatedAt });
      shown.delete(`${photo.path}@${photo.updatedAt}`);
      await deps.local.putJob({ path: photo.path, kind: "upload", notBefore: 0, attempts: 0 });
      rejected.delete(photo.path);
      await refreshPending();
      void flush();
    },

    async discard(path) {
      await deps.local.putJob({ path, kind: "remove", notBefore: deps.now() + REMOVE_GRACE_MS, attempts: 0 });
      await refreshPending();
    },

    async cancelDiscard(path) {
      const job = (await deps.local.jobs()).find((j) => j.path === path);
      if (job?.kind === "remove") {
        // A removal that has not run leaves the object and the local copy as they were: dropping the job is enough.
        await deps.local.deleteJob(path);
        await refreshPending();
      }
    },

    flush,

    async resolve(photo) {
      const key = `${photo.path}@${photo.updatedAt}`;
      const known = shown.get(key);
      if (known !== undefined) return known;
      const existing = inFlight.get(key);
      if (existing !== undefined) return existing;
      const work = (async () => {
        let url: string | null = null;
        try {
          const cached = await deps.local.getBlob(photo.path);
          url = cached !== undefined && cached.updatedAt >= photo.updatedAt ? deps.objectUrl(cached.blob) : await fetchFromCloud(photo);
        } catch {
          url = null;
        }
        if (url !== null) shown.set(key, url);
        return url;
      })().finally(() => inFlight.delete(key));
      inFlight.set(key, work);
      return work;
    },

    async freeCache() {
      if (deps.session() === null) return { count: 0, bytes: 0 };
      const waiting = new Set((await deps.local.jobs()).map((job) => job.path));
      let count = 0;
      let bytes = 0;
      for (const entry of await deps.local.blobSizes()) {
        if (waiting.has(entry.path) || rejected.has(entry.path)) continue;
        await deps.local.deleteBlob(entry.path);
        count += 1;
        bytes += entry.size;
      }
      return { count, bytes };
    },

    status: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
