import { ALL_DOMAIN_COLLECTION_SCHEMAS } from "./training-records";
import { ASSISTANT_COLLECTION, ASSISTANT_COLLECTION_SCHEMAS } from "./assistant-records";
import { OFF_CACHE_COLLECTION, OFF_COLLECTION_SCHEMAS } from "./off-records";
import { HISTORY_COLLECTION, HISTORY_COLLECTION_SCHEMAS } from "./history";
import type { CollectionSchemas } from "./record";

/**
 * The collections that live only on this device: written to the store, never to the outbox, never sent, never
 * taken from the server, not in backups unless asked for (see `StoreOptions.localOnly`). Pass it to the store
 * factories (`createMemoryStore`, `openIndexedDbStore`).
 */
export const LOCAL_ONLY_COLLECTIONS: ReadonlySet<string> = new Set([OFF_CACHE_COLLECTION, ASSISTANT_COLLECTION, HISTORY_COLLECTION]);

/** Synced plus local schemas: the one map the app validates writes with. Which of them sync is decided by `LOCAL_ONLY_COLLECTIONS`, not here. */
export const APP_COLLECTION_SCHEMAS: CollectionSchemas = { ...ALL_DOMAIN_COLLECTION_SCHEMAS, ...OFF_COLLECTION_SCHEMAS, ...ASSISTANT_COLLECTION_SCHEMAS, ...HISTORY_COLLECTION_SCHEMAS };
