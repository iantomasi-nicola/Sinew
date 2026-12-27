import { ASSISTANT_COLLECTION, HISTORY_COLLECTION, LEGACY_UNDO_COLLECTION, OFF_CACHE_COLLECTION } from "./local-names";

/**
 * The collections that live only on this device: written to the store, never to the outbox, never sent, never
 * taken from the server, not in backups unless asked for (see `StoreOptions.localOnly`). Pass it to the store
 * factories (`createMemoryStore`, `openIndexedDbStore`).
 */
export const LOCAL_ONLY_COLLECTIONS: ReadonlySet<string> = new Set([OFF_CACHE_COLLECTION, ASSISTANT_COLLECTION, HISTORY_COLLECTION, LEGACY_UNDO_COLLECTION]);
