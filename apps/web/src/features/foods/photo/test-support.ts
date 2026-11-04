import type { StorageBucket, StorageFailure, StorageSession } from "../../../sync/storage";
import { createMemoryPhotoLocal } from "./local";
import { createPhotoService, type PhotoService } from "./service";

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
}

/** A storage that keeps objects in memory and fails on demand. No network. */
export function fakeStorage(): FakeStorage {
  const state: FakeStorage = {
    objects: new Map(),
    calls: [],
    buckets: [],
    failNext: [],
    down: false,
    session: {
      userId: PHOTO_UID,
      storage: {
        from(bucket: string): StorageBucket {
          state.buckets.push(bucket);
          return {
            async upload(path, body, options) {
              state.calls.push(`upload:${path}`);
              const failure = state.down ? { message: "Failed to fetch" } : state.failNext.shift();
              if (failure !== undefined) return { error: failure };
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
  /** The clock; move it to let a grace period pass. */
  readonly clock: { now: number };
  /** Whether the account is signed in (the storage is reachable). */
  signedIn: boolean;
  /** Pictures downloaded through signed addresses. */
  readonly downloads: string[];
}

export function testPhotos(options: { readonly signedIn?: boolean } = {}): TestPhotos {
  const storage = fakeStorage();
  const clock = { now: 1_800_000_000_000 };
  const downloads: string[] = [];
  const handle: TestPhotos = {
    storage,
    clock,
    downloads,
    signedIn: options.signedIn ?? true,
    service: createPhotoService({
      local: createMemoryPhotoLocal(),
      session: () => (handle.signedIn ? storage.session : null),
      now: () => clock.now,
      download: async (url) => {
        downloads.push(url);
        const name = url.replace("https://storage.example.test/signed/", "");
        return storage.objects.get(name)?.blob ?? null;
      },
      objectUrl: (blob) => `blob:test/${blob.size}-${blob.type}`,
    }),
  };
  return handle;
}

export const thumb = (bytes = 2_000, type = "image/webp"): Blob => new Blob([new Uint8Array(bytes)], { type });
