import { MAX_PHOTO_BYTES } from "@sinew/domain";
import { z } from "zod";
import type { StorageFailure, StorageSession } from "../../../sync/storage";
import { hashOfPath, trustedPicture } from "./content";
import type { PhotoJob, PhotoLocal } from "./local";

/*
  The photos of foods and progress in the cloud (ADR 0009), from the device's side:
    - a thumbnail the person chose is kept on the device first and sent when there is a connection (a retryable queue);
    - `sync` compares the photos the records show with what the cloud has: it queues again what is missing there and
      fetches what is missing here, so every linked device ends up with every photo, offline included;
    - a photo leaves the cloud only when it was deleted here, its grace period is over and no record shows it;
    - when there is no room in the cloud the photo stays on the device and waits: nothing local is ever given up;
    - a photo is fetched through a short-lived signed address, which is never stored or shown: the bucket is private and
      the object is `<account id>/<path>`.
  The account's storage, the records, the clock and the fetching of a picture arrive as dependencies: the tests hand in fakes.
*/

export const PHOTO_BUCKET = "food-photos";
/** How long a signed address lives: long enough to download one thumbnail, short enough to be useless afterwards. */
export const SIGNED_URL_SECONDS = 120;
/** A deleted food's photo is removed from the cloud only after this long, so that «Undo» can bring the food back with its picture. */
export const REMOVE_GRACE_MS = 60 * 60 * 1000;

/** The device's copy of a photo that no record shows any more is kept this long: a restore point may bring the record back. */
export const FORGET_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
/** From this share of the quota on, the person is told that the room is running out. */
export const ROOM_WARNING_SHARE = 0.8;

export type PhotoFailure = "offline" | "too-big" | "bad-type" | "denied" | "unknown";

/**
 * `offline` when the request got no answer; the two refusals of the service that retrying cannot fix; `denied` for a
 * refusal of the access rules. The service often answers HTTP 400 and puts the real code in the body (`statusCode`), so that one is read first.
 */
export function classifyFailure(failure: StorageFailure | null | undefined): PhotoFailure {
  if (failure === null || failure === undefined) return "unknown";
  const inBody = Number(failure.statusCode ?? Number.NaN);
  const status = Number.isNaN(inBody) ? failure.status : inBody;
  if (status === undefined) return "offline";
  if (status === 413) return "too-big";
  if (status === 415) return "bad-type";
  if (status === 401 || status === 403) return "denied";
  return "unknown";
}

/** What `photo_storage_status()` answers (supabase/migrations, SNW-2113). */
const CloudSchema = z.object({ usedBytes: z.number().nonnegative(), quotaBytes: z.number().positive(), projectFull: z.boolean(), paths: z.array(z.string()) });

interface Cloud {
  readonly userId: string;
  usedBytes: number;
  readonly quotaBytes: number;
  readonly projectFull: boolean;
  readonly paths: Set<string>;
}

export interface PhotoStatus {
  /** Photos still to be sent. */
  readonly pending: number;
  /** Of those, the ones that wait because the cloud has no room: they stay on this device until there is. */
  readonly noRoom: number;
  /** An account is signed in and linked, so what is pending will really be sent. Without one nothing is expected to leave. */
  readonly signedIn: boolean;
  /** Photos the cloud refused for good (too big, wrong type): they stay on this device. */
  readonly rejected: readonly { readonly path: string; readonly reason: "too-big" | "bad-type" }[];
  /** The room of the account in the cloud, once the cloud has told it. */
  readonly room: { readonly usedBytes: number; readonly quotaBytes: number; readonly low: boolean } | null;
  /** Grows when photos arrive from the cloud, so a picture shown as missing is looked for again. */
  readonly arrivals: number;
}

/** Where one photo is: waiting to be sent, waiting for room, refused, safely in the cloud, or not known (signed out, not asked yet). */
export type PhotoPlace = "queued" | "no-room" | "refused" | "cloud" | "unknown";

export const NO_PHOTO_STATUS: PhotoStatus = { pending: 0, noRoom: 0, signedIn: false, rejected: [], room: null, arrivals: 0 };

export interface PhotoServiceDeps {
  readonly local: PhotoLocal;
  /** The signed-in account's storage, or `null` (signed out, local-only): nothing is lost, the queue waits. */
  readonly session: () => StorageSession | null;
  /** The photos the live records show: path and `updatedAt`. */
  readonly references: () => Promise<ReadonlyMap<string, number>>;
  readonly now: () => number;
  /** Downloads the picture behind a signed address. */
  readonly download: (url: string) => Promise<Blob | null>;
  /** An address for a blob the page can show (`URL.createObjectURL`). */
  readonly objectUrl: (blob: Blob) => string;
  /** False when the browser saves data or the device is short of space: photos are then fetched only when they are shown. */
  readonly mayFetchAhead?: () => Promise<boolean>;
  /** The most the device keeps of pictures the cloud also holds; beyond it the least recently used are dropped (they come back when shown). */
  readonly cacheLimitBytes?: number;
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
  /** `flush`, plus the comparison with the cloud when something changed or enough time has passed. */
  sync(): Promise<void>;
  /** An address to show the picture: the local copy, or one fetched from the cloud and then kept. `null` when it cannot be had now. */
  resolve(photo: PhotoRef): Promise<string | null>;
  /**
   * Free space on the device: delete the local copy of every photo the cloud says it holds, asked now (nothing waiting for
   * it, not refused). They are fetched again when shown, no longer ahead of time while the app stays open. Nothing
   * happens signed out or without an answer from the cloud: the device may hold the only copy.
   */
  freeCache(): Promise<FreedCache>;
  status(): PhotoStatus;
  place(path: string): PhotoPlace;
  subscribe(listener: () => void): () => void;
}

const BACKOFF_STEP_MS = 30_000;
const BACKOFF_MAX_MS = 60 * 60 * 1000;
/** The comparison is made again after this long even if no photo changed here, sooner while a photo is still missing. */
const COMPARE_EVERY_MS = 15 * 60 * 1000;
const COMPARE_MISSING_MS = 60 * 1000;
const MAX_FETCH_FAILURES = 3;
/** Thumbnails are at most 256 KB; this holds a few hundred of the usual size. */
export const CACHE_LIMIT_BYTES = 48 * 1024 * 1024;
/** A picture shown again is marked as used only when its mark is older than this, so looking at a list does not write for each row. */
const TOUCH_AFTER_MS = 60 * 60 * 1000;
/** An upload whose record never came (another account's photo, a save that failed) waits this long, then only the copy here is kept for a while. */
const UNCLAIMED_UPLOAD_MS = 24 * 60 * 60 * 1000;

export function createPhotoService(deps: PhotoServiceDeps): PhotoService {
  const listeners = new Set<() => void>();
  const rejected = new Map<string, "too-big" | "bad-type">();
  const shown = new Map<string, string>();
  const inFlight = new Map<string, Promise<Blob | null>>();
  let uploads: ReadonlySet<string> = new Set();
  let noRoom: ReadonlySet<string> = new Set();
  let cloud: Cloud | null = null;
  let arrivals = 0;
  let running: Promise<void> | null = null;
  let again = false;
  let compareWanted = false;
  let fetching: Promise<void> | null = null;
  /** The person made room on this device: what was freed must not come back by itself. */
  let freed = false;
  /** What the last comparison looked at, and when the next one is due anyway. */
  let compared: { readonly key: string; readonly next: number } | null = null;
  let snapshot: PhotoStatus = NO_PHOTO_STATUS;

  function publish(): void {
    const session = deps.session();
    const known = session !== null && cloud !== null && cloud.userId === session.userId ? cloud : null;
    snapshot = {
      pending: uploads.size,
      noRoom: [...noRoom].filter((path) => uploads.has(path)).length,
      signedIn: session !== null,
      rejected: [...rejected].map(([path, reason]) => ({ path, reason })),
      room: known === null ? null : { usedBytes: known.usedBytes, quotaBytes: known.quotaBytes, low: known.projectFull || known.usedBytes >= known.quotaBytes * ROOM_WARNING_SHARE },
      arrivals,
    };
    for (const listener of listeners) listener();
  }

  /** With `refs`, only the photos the records show count: another account's data waiting on this device is not this account's queue. */
  async function refresh(refs?: ReadonlyMap<string, number>): Promise<void> {
    uploads = new Set((await deps.local.jobs()).filter((job) => job.kind === "upload" && (refs === undefined || refs.has(job.path))).map((job) => job.path));
    publish();
  }

  const putJob = (path: string, kind: PhotoJob["kind"], notBefore: number): Promise<void> => deps.local.putJob({ path, kind, notBefore, attempts: 0 });

  /** What the account has in the cloud. `false`: it could not be asked (offline, or a server without the function): uploads go on, the server's own rules still hold. */
  async function readCloud(session: StorageSession): Promise<boolean> {
    if (cloud?.userId !== session.userId) cloud = null;
    try {
      const { data, error } = await session.photoStatus();
      const parsed = error === null ? CloudSchema.safeParse(data) : null;
      if (parsed?.success !== true) return false;
      const { paths, ...rest } = parsed.data;
      cloud = { ...rest, userId: session.userId, paths: new Set(paths) };
      return true;
    } catch {
      return false;
    }
  }

  async function upload(job: PhotoJob, session: StorageSession, refs: ReadonlyMap<string, number>): Promise<PhotoFailure | "done" | "no-room"> {
    const cached = await deps.local.getBlob(job.path);
    if (cached === undefined) return "done";
    const named = hashOfPath(job.path) !== null;
    // Same name, same content: already there (sent by another device, or by a request whose answer was lost).
    if (named && cloud?.paths.has(job.path) === true) return "done";
    // A name from before the rule can mean two pictures: only the one the record shows may be sent.
    if (!named && cached.updatedAt < (refs.get(job.path) ?? 0)) return "done";
    const picture = await trustedPicture(job.path, cached.blob);
    if (picture === null) return cached.blob.size > MAX_PHOTO_BYTES ? "too-big" : "bad-type";
    const full = (): boolean => cloud !== null && (cloud.projectFull || cloud.usedBytes + picture.size > cloud.quotaBytes);
    if (full()) return "no-room";
    const { error } = await session.storage.from(PHOTO_BUCKET).upload(`${session.userId}/${job.path}`, picture, { contentType: picture.type, upsert: true });
    if (error !== null) {
      const failure = classifyFailure(error);
      // A refusal of the access rules is also how the server says that there is no room left: ask it.
      return failure === "denied" && (await readCloud(session)) && full() ? "no-room" : failure;
    }
    if (cloud !== null && !cloud.paths.has(job.path)) {
      cloud.paths.add(job.path);
      cloud.usedBytes += picture.size;
    }
    return "done";
  }

  async function remove(job: PhotoJob, session: StorageSession | null): Promise<PhotoFailure | "done" | "later"> {
    // The person deleted it: the copy here goes when its time comes, account or not.
    await deps.local.deleteBlob(job.path);
    if (session === null) return "later";
    const { error } = await session.storage.from(PHOTO_BUCKET).remove([`${session.userId}/${job.path}`]);
    if (error !== null) return classifyFailure(error);
    cloud?.paths.delete(job.path);
    return "done";
  }

  /** Queues what the cloud lacks, and starts the countdown of the copies no record shows. Needs a fresh `cloud`. Returns whether there is something new to send. */
  async function compare(refs: ReadonlyMap<string, number>, known: Cloud): Promise<boolean> {
    let queued = false;
    const jobs = new Map((await deps.local.jobs()).map((job) => [job.path, job]));
    for (const path of await deps.local.paths()) {
      const job = jobs.get(path);
      if (refs.has(path)) {
        if ((job === undefined || job.kind === "forget") && !known.paths.has(path) && !rejected.has(path)) {
          await putJob(path, "upload", 0);
          queued = true;
        }
      } else if (job === undefined) {
        await putJob(path, "forget", deps.now() + FORGET_AFTER_MS);
      } else if (job.kind === "upload" && ((await deps.local.getBlob(path))?.updatedAt ?? 0) < deps.now() - UNCLAIMED_UPLOAD_MS) {
        await putJob(path, "forget", deps.now() + FORGET_AFTER_MS);
      }
    }
    return queued;
  }

  async function runJobs(due: readonly PhotoJob[], refs: ReadonlyMap<string, number>, session: StorageSession | null): Promise<void> {
    const waiting = new Set<string>();
    let offline = false;
    for (const job of due) {
      // The account changed meanwhile: the rest belongs to another run.
      if (deps.session()?.userId !== session?.userId) return;
      const referenced = refs.has(job.path);
      if (job.kind !== "upload" && referenced) {
        await deps.local.deleteJob(job.path);
        continue;
      }
      if (job.kind === "forget") {
        await deps.local.deleteBlob(job.path);
        await deps.local.deleteJob(job.path);
        continue;
      }
      // An upload no record of this archive shows (its record is being written, or it belongs to another account's data) must not leave.
      if (offline || (job.kind === "upload" && (session === null || !referenced))) continue;
      let outcome: PhotoFailure | "done" | "later" | "no-room";
      try {
        outcome = job.kind === "remove" ? await remove(job, session) : await upload(job, session as StorageSession, refs);
      } catch {
        outcome = "offline";
      }
      if (outcome === "later") continue;
      if (outcome === "done" || outcome === "too-big" || outcome === "bad-type") {
        // Replaced meanwhile (a new intention for the same path): that one stays.
        const now = (await deps.local.jobs()).find((j) => j.path === job.path);
        if (now?.kind === job.kind && now.notBefore === job.notBefore) await deps.local.deleteJob(job.path);
        if (outcome === "done") rejected.delete(job.path);
        // Retrying cannot help: the picture stays on this device, the screen says so.
        else rejected.set(job.path, outcome);
      } else if (outcome === "no-room") {
        waiting.add(job.path);
      } else if (outcome === "offline") {
        offline = true;
      } else {
        const attempts = job.attempts + 1;
        await deps.local.putJob({ ...job, attempts, notBefore: deps.now() + Math.min(attempts * BACKOFF_STEP_MS, BACKOFF_MAX_MS) });
      }
    }
    if (!offline) noRoom = waiting;
  }

  async function run(): Promise<void> {
    const session = deps.session();
    // Taken before anything is read: a comparison asked for from here on is another one, on newer records.
    const wantsCompare = compareWanted;
    compareWanted = false;
    // The jobs first, the records after: a photo is deleted from its record before its removal is queued, so a removal
    // in this list is always judged on records that already know about it.
    const due = (await deps.local.jobs()).filter((job) => job.notBefore <= deps.now());
    const refs = await deps.references();
    if (session !== null) {
      const key = `${session.userId}\n${[...refs.keys()].sort().join("\n")}`;
      const compareNow = wantsCompare && (compared === null || compared.key !== key || deps.now() >= compared.next);
      const sending = due.some((job) => job.kind === "upload" && refs.has(job.path));
      if ((compareNow || sending) && (await readCloud(session)) && compareNow && cloud !== null) {
        const known: Cloud = cloud;
        if (await compare(refs, known)) again = true;
        const here = new Set(await deps.local.paths());
        const missing = [...refs].filter(([path]) => !here.has(path));
        compared = { key, next: deps.now() + (missing.length > 0 ? COMPARE_MISSING_MS : COMPARE_EVERY_MS) };
        const wanted = missing.filter(([path]) => known.paths.has(path)).sort((a, b) => b[1] - a[1]);
        if (wanted.length > 0 && !freed && (await deps.mayFetchAhead?.()) !== false) fetchAhead(wanted, session.userId);
      }
    }
    await runJobs(due, refs, session);
    if (session !== null) await trimCache(session);
    await refresh(refs);
  }

  /** Over the limit: drops the least recently used copies the cloud holds, never one that waits to be sent, is refused, or is not in the cloud. */
  async function trimCache(session: StorageSession): Promise<void> {
    if (cloud?.userId !== session.userId) return;
    const held = cloud.paths;
    const limit = deps.cacheLimitBytes ?? CACHE_LIMIT_BYTES;
    const entries = await deps.local.blobSizes();
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    if (total <= limit) return;
    const waiting = new Set((await deps.local.jobs()).map((job) => job.path));
    for (const entry of entries.filter((e) => held.has(e.path) && !waiting.has(e.path) && !rejected.has(e.path)).sort((a, b) => a.usedAt - b.usedAt)) {
      if (total <= limit) break;
      await deps.local.deleteBlob(entry.path);
      total -= entry.size;
    }
  }

  // A call that arrives while a run is going asks for one more pass, so a job queued meanwhile is never missed.
  function flush(): Promise<void> {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await run();
        } while (again);
      } catch {
        // Only the device's own storage can fail here; every job is still queued and the next call starts over.
      } finally {
        // In the same step as the last look at `again`: a call can never fall between the two and be forgotten.
        running = null;
      }
    })();
    return running;
  }

  /** The picture of the cloud, checked and kept on the device; `null` when it cannot be had now. */
  function fetchFromCloud(photo: PhotoRef): Promise<Blob | null> {
    const existing = inFlight.get(photo.path);
    if (existing !== undefined) return existing;
    const work = (async () => {
      const session = deps.session();
      if (session === null) return null;
      // Another request for this path may have finished since the caller looked: the copy on the device is then current, and the cloud is not asked again.
      const kept = await deps.local.getBlob(photo.path).catch(() => undefined);
      if (kept !== undefined && isCurrent(kept.updatedAt, photo)) return kept.blob;
      const { data, error } = await session.storage.from(PHOTO_BUCKET).createSignedUrl(`${session.userId}/${photo.path}`, SIGNED_URL_SECONDS);
      if (error !== null || data === null) return null;
      const received = await deps.download(data.signedUrl);
      const blob = received === null ? null : await trustedPicture(photo.path, received);
      // Signed out (or everything erased) while it was arriving: it must not be left behind on this device.
      if (blob === null || deps.session()?.userId !== session.userId) return null;
      // A device without room still shows the picture; it is fetched again next time.
      await deps.local.putBlob({ path: photo.path, blob, updatedAt: photo.updatedAt, usedAt: deps.now() }).catch(() => undefined);
      return blob;
    })()
      .catch(() => null)
      .finally(() => inFlight.delete(photo.path));
    inFlight.set(photo.path, work);
    return work;
  }

  /** Fetches the photos this device lacks, newest first, one at a time, without holding up what must be sent. Gives up after a few failures in a row or when the device has no room: the next comparison resumes. */
  function fetchAhead(wanted: readonly (readonly [string, number])[], userId: string): void {
    fetching ??= (async () => {
      let failures = 0;
      for (const [path, updatedAt] of wanted) {
        if (freed || deps.session()?.userId !== userId || failures >= MAX_FETCH_FAILURES) break;
        if ((await fetchFromCloud({ path, updatedAt })) === null) {
          failures += 1;
          continue;
        }
        failures = 0;
        if ((await deps.local.getBlob(path)) === undefined) break;
        arrivals += 1;
        publish();
      }
    })()
      .catch(() => undefined)
      .finally(() => {
        fetching = null;
      });
  }

  return {
    async stage(photo, blob) {
      await deps.local.putBlob({ path: photo.path, blob, updatedAt: photo.updatedAt, usedAt: deps.now() });
      shown.delete(keyOf(photo));
      await putJob(photo.path, "upload", 0);
      rejected.delete(photo.path);
      await refresh();
      void flush();
    },

    async discard(path) {
      await putJob(path, "remove", deps.now() + REMOVE_GRACE_MS);
      rejected.delete(path);
      await refresh();
    },

    async cancelDiscard(path) {
      const job = (await deps.local.jobs()).find((j) => j.path === path);
      if (job?.kind !== "remove") return;
      // The photo may never have reached the cloud before it was deleted: queue it again (what is already there is not sent twice).
      if ((await deps.local.getBlob(path)) === undefined) await deps.local.deleteJob(path);
      else await putJob(path, "upload", 0);
      await refresh();
      void flush();
    },

    flush,

    sync() {
      compareWanted = true;
      return flush();
    },

    async resolve(photo) {
      const key = keyOf(photo);
      const known = shown.get(key);
      if (known !== undefined) return known;
      const cached = await deps.local.getBlob(photo.path).catch(() => undefined);
      const current = cached !== undefined && isCurrent(cached.updatedAt, photo);
      if (current && deps.now() - (cached.usedAt ?? cached.updatedAt) > TOUCH_AFTER_MS) await deps.local.putBlob({ ...cached, usedAt: deps.now() }).catch(() => undefined);
      const blob = current ? cached.blob : await fetchFromCloud(photo);
      if (blob === null) return null;
      const url = shown.get(key) ?? deps.objectUrl(blob);
      shown.set(key, url);
      return url;
    },

    async freeCache() {
      const session = deps.session();
      if (session === null || !(await readCloud(session)) || cloud === null) return { count: 0, bytes: 0 };
      const { paths: held } = cloud;
      freed = true;
      const waiting = new Set((await deps.local.jobs()).map((job) => job.path));
      let count = 0;
      let bytes = 0;
      for (const entry of await deps.local.blobSizes()) {
        if (!held.has(entry.path) || waiting.has(entry.path) || rejected.has(entry.path)) continue;
        await deps.local.deleteBlob(entry.path);
        count += 1;
        bytes += entry.size;
      }
      return { count, bytes };
    },

    status: () => snapshot,

    place(path) {
      if (rejected.has(path)) return "refused";
      if (uploads.has(path)) return noRoom.has(path) ? "no-room" : "queued";
      return cloud?.paths.has(path) === true && snapshot.signedIn ? "cloud" : "unknown";
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The copy kept on the device shows this photo: its path names its content, or it is not older than the record. */
function isCurrent(keptAt: number, photo: PhotoRef): boolean {
  return hashOfPath(photo.path) !== null || keptAt >= photo.updatedAt;
}

/** A named-by-content path is one picture for ever; an older path is one picture per `updatedAt`. */
function keyOf(photo: PhotoRef): string {
  return hashOfPath(photo.path) === null ? `${photo.path}@${photo.updatedAt}` : photo.path;
}
