/*
  The searches of the reference database kept on the device, per query and with their date (SNW-723). What is stored is the
  body of the service's answer and nothing else: never the address (the key is part of it), never the key. The answer is read
  again with the same code as a fresh one, so a damaged or tampered copy is cleaned the same way.
*/

export interface SearchCache {
  /** The answer kept for a search text and the moment it was kept, or `null`. */
  read(query: string): Promise<{ readonly body: unknown; readonly at: number } | null>;
  write(query: string, body: unknown): Promise<void>;
}

/** A copy younger than this is used without asking; an older one only when the request does not arrive. */
export const SEARCH_CACHE_DAYS = 30;
const MAX_ENTRIES = 40;
const STORAGE_KEY = "sinew.usda.searches.v1";

/** The same search written differently is one search. */
export const searchKey = (query: string): string => query.trim().toLowerCase().replace(/\s+/g, " ");

export function createMemorySearchCache(now: () => number = Date.now): SearchCache {
  const entries = new Map<string, { body: unknown; at: number }>();
  return {
    read: async (query) => entries.get(searchKey(query)) ?? null,
    write: async (query, body) => void entries.set(searchKey(query), { body, at: now() }),
  };
}

type Stored = Readonly<Record<string, { readonly body: unknown; readonly at: number }>>;

function load(storage: Pick<Storage, "getItem">): Stored {
  try {
    const text = storage.getItem(STORAGE_KEY);
    const parsed: unknown = text === null ? null : JSON.parse(text);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Stored) : {};
  } catch {
    return {};
  }
}

/** The browser's `localStorage` (or any storage like it): at most a few dozen searches, the oldest dropped first; a full or damaged store is a miss, never an error. */
export function createStorageSearchCache(storage: Pick<Storage, "getItem" | "setItem">, now: () => number = Date.now): SearchCache {
  return {
    async read(query) {
      const entry = load(storage)[searchKey(query)];
      return entry !== undefined && typeof entry.at === "number" && Number.isFinite(entry.at) ? entry : null;
    },
    async write(query, body) {
      const next = { ...load(storage), [searchKey(query)]: { body, at: now() } };
      const kept = Object.entries(next)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_ENTRIES);
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
      } catch {
        // No room or a private window: the search simply is not kept.
      }
    },
  };
}
