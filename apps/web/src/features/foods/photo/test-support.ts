import type { StorageBucket, StorageFailure, StorageSession } from "../../../sync/storage";
import { MAX_PHOTO_BYTES } from "@sinew/domain";
import { createMemoryPhotoLocal, type PhotoLocal } from "./local";
import { createPhotoService, type PhotoService, type PhotoServiceDeps } from "./service";

/** The account that owns the fake storage. Invented. */
export const PHOTO_UID = "22222222-2222-4222-8222-222222222222";

export interface FakeStorage {
  readonly session: StorageSession;
  /** Objects by name (`<uid>/<path>`). */
  readonly objects: Map<string, { readonly blob: Blob; readonly contentType: string }>;
  /** Every call, in order: `upload:<name>`, `remove:<name>`, `sign:<name>`. */
  readonly calls: string[];
  readonly buckets: string[];
  /** Fails the next calls (one entry per call, `undefined` = succeed). */
  failNext: (StorageFailure | undefined)[];
  /** While true every call fails like a lost connection. */
  down: boolean;
  /** The limits the server enforces (the real ones are in the migration). */
  quotaBytes: number;
  projectFull: boolean;
  /** How many times the usage was asked. */
  statusCalls: number;
  /** False: a server where the migration of the quota has not been applied yet. */
  hasStatus: boolean;
}

const used = (objects: FakeStorage["objects"]): number => [...objects.values()].reduce((sum, object) => sum + object.blob.size, 0);

/**
 * A storage that keeps objects in memory, applies the bucket's size limit and the quota like the real one (a refusal by
 * the access rules is HTTP 400 with 403 in the body) and fails on demand. No network. Two devices can share one.
 */
export function fakeStorage(): FakeStorage {
  const state: FakeStorage = {
    objects: new Map(),
    calls: [],
    buckets: [],
    failNext: [],
    down: false,
    quotaBytes: 500_000_000,
    projectFull: false,
    statusCalls: 0,
    hasStatus: true,
    session: {
      async photoStatus() {
        state.statusCalls += 1;
        if (state.down || !state.hasStatus) return { data: null, error: { message: state.down ? "Failed to fetch" : "no such function" } };
        const prefix = `${PHOTO_UID}/`;
        return { data: { usedBytes: used(state.objects), quotaBytes: state.quotaBytes, projectFull: state.projectFull, paths: [...state.objects.keys()].map((name) => name.slice(prefix.length)) }, error: null };
      },
      userId: PHOTO_UID,
      storage: {
        from(bucket: string): StorageBucket {
          state.buckets.push(bucket);
          return {
            async upload(path, body, options) {
              state.calls.push(`upload:${path}`);
              const failure = state.down ? { message: "Failed to fetch" } : state.failNext.shift();
              if (failure !== undefined) return { error: failure };
              if (body.size > MAX_PHOTO_BYTES) return { error: { message: "Payload too large", status: 400, statusCode: "413" } };
              if (state.projectFull || used(state.objects) >= state.quotaBytes) return { error: { message: "new row violates row-level security policy", status: 400, statusCode: "403" } };
              state.objects.set(path, { blob: body, contentType: options.contentType });
              return { error: null };
            },
            async remove(paths) {
              const failure = state.down ? { message: "Failed to fetch" } : state.failNext.shift();
              for (const path of paths) state.calls.push(`remove:${path}`);
              if (failure !== undefined) return { error: failure };
              for (const path of paths) state.objects.delete(path);
              return { error: null };
            },
            async createSignedUrl(path) {
              state.calls.push(`sign:${path}`);
              const failure = state.down ? { message: "Failed to fetch" } : state.failNext.shift();
              if (failure !== undefined) return { data: null, error: failure };
              return state.objects.has(path) ? { data: { signedUrl: `https://storage.example.test/signed/${path}` }, error: null } : { data: null, error: { message: "Object not found", status: 404 } };
            },
          };
        },
      },
    },
  };
  return state;
}

export interface TestPhotos {
  readonly service: PhotoService;
  readonly storage: FakeStorage;
  readonly local: PhotoLocal;
  /** The clock; move it to let a grace period pass. */
  readonly clock: { now: number };
  /** Whether the account is signed in and linked (the storage is reachable). */
  signedIn: boolean;
  /** Pictures downloaded through signed addresses. */
  readonly downloads: string[];
}

export interface TestPhotosOptions {
  readonly signedIn?: boolean;
  /** Shared by two devices of the same account. */
  readonly storage?: FakeStorage;
  readonly clock?: { now: number };
  readonly local?: PhotoLocal;
  /** The photos the records show. By default: every photo kept here that is not waiting to be removed. */
  readonly references?: PhotoServiceDeps["references"];
  readonly mayFetchAhead?: () => Promise<boolean>;
  readonly cacheLimitBytes?: number;
}

export function testPhotos(options: TestPhotosOptions = {}): TestPhotos {
  const storage = options.storage ?? fakeStorage();
  const clock = options.clock ?? { now: 1_800_000_000_000 };
  const local = options.local ?? createMemoryPhotoLocal();
  const downloads: string[] = [];
  const kept = async (): Promise<ReadonlyMap<string, number>> => {
    const removed = new Set((await local.jobs()).filter((job) => job.kind === "remove").map((job) => job.path));
    return new Map((await local.paths()).filter((path) => !removed.has(path)).map((path) => [path, 0]));
  };
  const handle: TestPhotos = {
    storage,
    local,
    clock,
    downloads,
    signedIn: options.signedIn ?? true,
    service: createPhotoService({
      local,
      session: () => (handle.signedIn ? storage.session : null),
      references: options.references ?? kept,
      now: () => clock.now,
      download: async (url) => {
        downloads.push(url);
        const name = url.replace("https://storage.example.test/signed/", "");
        return storage.objects.get(name)?.blob ?? null;
      },
      objectUrl: (blob) => `blob:test/${blob.size}-${blob.type}`,
      ...(options.mayFetchAhead === undefined ? {} : { mayFetchAhead: options.mayFetchAhead }),
      ...(options.cacheLimitBytes === undefined ? {} : { cacheLimitBytes: options.cacheLimitBytes }),
    }),
  };
  return handle;
}

/** A picture of exactly `bytes` bytes with a real header and nothing inside; `seed` makes two of the same size differ. */
export function thumb(bytes = 2_000, type: "image/webp" | "image/jpeg" = "image/webp", seed = 0): Blob {
  const data = new Uint8Array(bytes);
  const write = (at: number, values: readonly number[]): void => data.set(values, at);
  const ascii = (text: string): number[] => [...text].map((char) => char.charCodeAt(0));
  if (type === "image/webp") {
    // RIFF header and one chunk that fills the rest.
    const view = new DataView(data.buffer);
    write(0, ascii("RIFF"));
    view.setUint32(4, bytes - 8, true);
    write(8, ascii("WEBPVP8 "));
    view.setUint32(16, bytes - 20, true);
    data[20] = seed;
  } else {
    // Start, one empty scan, its data, end.
    write(0, [0xff, 0xd8, 0xff, 0xda, 0, 2, seed]);
    write(bytes - 2, [0xff, 0xd9]);
  }
  return new Blob([data], { type });
}
