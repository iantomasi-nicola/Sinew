import { z } from "zod";
import { PreparedPhotoSchema, type PreparedPhoto } from "./photo";

/*
  Photos waiting for a connection. They are kept ONLY while the AI cannot be reached (offline), under the address of the
  food's editor, and removed the moment they are sent or the person drops them. A separate small database: these are
  pictures, not records, so they never enter the archive, the backup or the sync.
*/

export interface PendingStore {
  load(key: string): Promise<readonly PreparedPhoto[]>;
  /** `false` when the device would not keep them (private window, no space): the screen then says so. */
  save(key: string, photos: readonly PreparedPhoto[]): Promise<boolean>;
  clear(key: string): Promise<void>;
}

const DATABASE = "sinew-capture";
const STORE = "pending";
const PhotosSchema = z.array(PreparedPhotoSchema).max(8);

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(STORE, mode);
        const request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error);
        };
      }),
  );
}

/** Forgets every photo that waits for a connection. Fails when they cannot be removed. */
export async function erasePendingPhotos(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}

export function createIdbPendingStore(): PendingStore {
  return {
    async load(key) {
      try {
        const stored: unknown = await run("readonly", (store) => store.get(key));
        if (stored === undefined) return [];
        const parsed = PhotosSchema.safeParse(stored);
        if (parsed.success) return parsed.data;
        await run("readwrite", (store) => store.delete(key));
        return [];
      } catch {
        return [];
      }
    },
    async save(key, photos) {
      try {
        await run("readwrite", (store) => store.put(photos, key));
        return true;
      } catch {
        return false;
      }
    },
    async clear(key) {
      try {
        await run("readwrite", (store) => store.delete(key));
      } catch {
        // Nothing was kept, or it cannot be removed: either way nothing is waiting.
      }
    },
  };
}
