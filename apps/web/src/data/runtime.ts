import { ALL_DOMAIN_COLLECTION_SCHEMAS, createMemoryStore, openIndexedDbStore, storageManagerPort, type LocalStore, type StoragePort } from "@sinew/data";
import { openSyncedData, type SyncPolicy } from "@sinew/sync";
import { createSupabaseGateway, parseSupabaseConfig, type AuthGateway } from "../sync/auth";
import { browserKeyValue, browserTiming, type KeyValue } from "../sync/browser";
import { createSyncService } from "../sync/service";
import type { AppRuntime } from "./types";

/** Name of the IndexedDB database that holds every record of the app. */
export const DATABASE_NAME = "sinew";
const NODE_KEY = "sinew.node";

export interface RuntimeDeps {
  readonly store: LocalStore;
  readonly durable: boolean;
  readonly gateway: AuthGateway | null;
  readonly kv: KeyValue;
  readonly storage: StoragePort;
  readonly writeDebounceMs?: number;
  readonly policy?: Partial<SyncPolicy>;
}

/**
 * The stable identity of this install inside every stamp (`[0-9a-z-]{1,64}`). It lives next to the other device settings;
 * if the browser forgets it, a new one is drawn, which is safe: stamps still order by time and counter.
 */
export function deviceNode(kv: KeyValue): string {
  const saved = kv.get(NODE_KEY);
  if (saved !== null && /^[0-9a-z-]{1,64}$/.test(saved)) return saved;
  const fresh = crypto.randomUUID();
  kv.set(NODE_KEY, fresh);
  return fresh;
}

/** Wire the synced data and the sync service over a store and an account gateway. Everything the browser provides arrives in `deps`. */
export async function createRuntime(deps: RuntimeDeps): Promise<AppRuntime> {
  const data = await openSyncedData({
    store: deps.store,
    node: deviceNode(deps.kv),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    schemas: ALL_DOMAIN_COLLECTION_SCHEMAS,
  });
  const sync = createSyncService({ data, gateway: deps.gateway, timing: browserTiming, kv: deps.kv, ...(deps.writeDebounceMs === undefined ? {} : { writeDebounceMs: deps.writeDebounceMs }), ...(deps.policy === undefined ? {} : { policy: deps.policy }) });
  return { data, durable: deps.durable, storage: deps.storage, sync };
}

/** IndexedDB when the browser has it; otherwise memory, which the interface declares because a reload loses everything. */
async function openLocalStore(): Promise<{ readonly store: LocalStore; readonly durable: boolean }> {
  try {
    if (typeof indexedDB === "undefined") throw new Error("IndexedDB is not available");
    return { store: await openIndexedDbStore(DATABASE_NAME), durable: true };
  } catch {
    return { store: createMemoryStore(), durable: false };
  }
}

/** The app start: local archive, Supabase from the build configuration, and the browser events that trigger a sync. */
export async function startBrowserRuntime(env: ImportMetaEnv): Promise<AppRuntime> {
  const { store, durable } = await openLocalStore();
  const config = parseSupabaseConfig({ url: env.VITE_SUPABASE_URL, key: env.VITE_SUPABASE_PUBLISHABLE_KEY });
  const runtime = await createRuntime({
    store,
    durable,
    gateway: config === null ? null : createSupabaseGateway(config),
    kv: browserKeyValue(),
    storage: storageManagerPort(navigator.storage),
  });
  const again = (): void => void runtime.sync.syncNow();
  window.addEventListener("online", again);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") again();
  });
  return runtime;
}
