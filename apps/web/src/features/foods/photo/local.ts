/*
  What this device keeps of the photos of foods (ADR 0009): the thumbnails themselves (so a picture is shown without the
  network and a new one can wait for a connection) and the list of things still to tell the cloud. A separate small
  database, never the records: pictures do not enter the archive, the backup or the sync.
*/

export interface CachedPhoto {
  /** The relative path of `Food.photo` (the account folder is added when talking to the cloud). */
  readonly path: string;
  readonly blob: Blob;
  /** `Food.photo.updatedAt` of the version this blob is. */
  readonly updatedAt: number;
}

/** One pending thing per path; the newest intention for a path replaces the older. */
export interface PhotoJob {
  readonly path: string;
  /**
   * `upload` and `remove` concern the cloud; `forget` only this device: the copy of a photo no record shows any more
   * (deleted on another device) is dropped when its time comes, if nothing shows it by then.
   */
  readonly kind: "upload" | "remove" | "forget";
  /** Not before this moment (epoch ms): a deletion waits a little so that «Undo» can still bring the food back. */
  readonly notBefore: number;
  readonly attempts: number;
}

export interface PhotoLocal {
  getBlob(path: string): Promise<CachedPhoto | undefined>;
  /** What is kept, without loading the pictures: the path and the size of each. */
  blobSizes(): Promise<readonly { readonly path: string; readonly size: number }[]>;
  putBlob(entry: CachedPhoto): Promise<void>;
  /** The paths of every thumbnail kept here. */
  paths(): Promise<readonly string[]>;
  deleteBlob(path: string): Promise<void>;
  jobs(): Promise<readonly PhotoJob[]>;
  putJob(job: PhotoJob): Promise<void>;
  deleteJob(path: string): Promise<void>;
  /** Forgets every picture and every pending job of this device. */
  eraseAll(): Promise<void>;
}

export function createMemoryPhotoLocal(): PhotoLocal {
  const blobs = new Map<string, CachedPhoto>();
  const jobs = new Map<string, PhotoJob>();
  return {
    getBlob: async (path) => blobs.get(path),
    blobSizes: async () => [...blobs.values()].map((entry) => ({ path: entry.path, size: entry.blob.size })),
    putBlob: async (entry) => void blobs.set(entry.path, entry),
    paths: async () => [...blobs.keys()],
    deleteBlob: async (path) => void blobs.delete(path),
    jobs: async () => [...jobs.values()],
    putJob: async (job) => void jobs.set(job.path, job),
    deleteJob: async (path) => void jobs.delete(path),
    eraseAll: async () => {
      blobs.clear();
      jobs.clear();
    },
  };
}

const DATABASE = "sinew-photos";
const BLOBS = "blobs";
const JOBS = "jobs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(BLOBS, { keyPath: "path" });
      request.result.createObjectStore(JOBS, { keyPath: "path" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** IndexedDB, opened on first use. The caller falls back to memory when the browser refuses (private window). */
export function createIdbPhotoLocal(): PhotoLocal {
  let database: Promise<IDBDatabase> | null = null;
  async function run<T>(store: string, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    database ??= open();
    const db = await database;
    return new Promise<T>((resolve, reject) => {
      const request = work(db.transaction(store, mode).objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return {
    getBlob: (path) => run<CachedPhoto | undefined>(BLOBS, "readonly", (s) => s.get(path)),
    blobSizes: async () => (await run<CachedPhoto[]>(BLOBS, "readonly", (s) => s.getAll())).map((entry) => ({ path: entry.path, size: entry.blob.size })),
    putBlob: async (entry) => void (await run(BLOBS, "readwrite", (s) => s.put(entry))),
    paths: async () => (await run(BLOBS, "readonly", (s) => s.getAllKeys())).map(String),
    deleteBlob: async (path) => void (await run(BLOBS, "readwrite", (s) => s.delete(path))),
    jobs: () => run<PhotoJob[]>(JOBS, "readonly", (s) => s.getAll()),
    putJob: async (job) => void (await run(JOBS, "readwrite", (s) => s.put(job))),
    deleteJob: async (path) => void (await run(JOBS, "readwrite", (s) => s.delete(path))),
    eraseAll: async () => {
      await run(BLOBS, "readwrite", (s) => s.clear());
      await run(JOBS, "readwrite", (s) => s.clear());
    },
  };
}

/** The browser's database when it exists, memory otherwise (pictures then last until the page is closed). */
export function createBrowserPhotoLocal(): PhotoLocal {
  return typeof indexedDB === "undefined" ? createMemoryPhotoLocal() : createIdbPhotoLocal();
}
