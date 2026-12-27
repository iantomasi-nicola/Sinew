/**
 * The names of the collections that live only on this device. They are plain strings in a file of their own so that the app can know
 * which collections never sync (`LOCAL_ONLY_COLLECTIONS`, needed to open the store) without loading the schemas of those collections.
 */
export const ASSISTANT_COLLECTION = "assistant_exchanges";
export const HISTORY_COLLECTION = "record_history";
export const OFF_CACHE_COLLECTION = "off_cache";
export const LEGACY_UNDO_COLLECTION = "legacy_undo";
