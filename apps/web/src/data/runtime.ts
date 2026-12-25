import { createLazySchemas, createMemoryStore, LOCAL_ONLY_COLLECTIONS, withHistory, openIndexedDbStore, StoreOpenError, storageManagerPort, type LocalStore, type StoragePort } from "@sinew/data";
import { openSyncedData, type SyncPolicy } from "@sinew/sync";
import { createSupabaseGateway, parseSupabaseConfig, type AuthGateway } from "../sync/auth";
import { browserKeyValue, browserTiming, type KeyValue } from "../sync/browser";
import { createSyncService } from "../sync/service";
import { guardStore, storageAlert, type StorageAlert } from "./storage-alert";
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
  /** Where a write refused for lack of space is reported; the app's shared one by default. */
  readonly alert?: StorageAlert;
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

/** Runs `job` after the page has loaded and the browser has a free moment (at most 1,5 s after the load), or at once where there is no page to wait for. */
function warmWhenIdle(job: () => void): void {
  if (typeof window === "undefined" || typeof document === "undefined") return job();
  const later = (): void => {
    if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(job, { timeout: 1500 });
    else window.setTimeout(job, 200);
  };
  if (document.readyState === "complete") later();
  else window.addEventListener("load", later, { once: true });
}

/** Wire the synced data and the sync service over a store and an account gateway. Everything the browser provides arrives in `deps`. */
export async function createRuntime(deps: RuntimeDeps): Promise<AppRuntime> {
  // The record schemas are a chunk of their own: not in the first download, fetched before the first write, pull or import (the data layer awaits `loadSchemas`).
  const lazy = createLazySchemas(async () => (await import("@sinew/data/app-schemas")).APP_COLLECTION_SCHEMAS);
  const data = await openSyncedData({
    store: guardStore(withHistory(deps.store, () => Date.now()), deps.alert ?? storageAlert),
    node: deviceNode(deps.kv),
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
    schemas: lazy.schemas,
    loadSchemas: lazy.load,
  });
  // Warm the chunk once the first screen is drawn (the page has loaded and the browser is idle, in a couple of seconds at most), so it does not compete with it for the network. Every write awaits `loadSchemas` anyway, so this is only for a person who goes offline soon after opening the app. A failure here is not an error (the first write asks again).
  warmWhenIdle(() => void lazy.load().catch(() => undefined));
  const sync = createSyncService({ data, gateway: deps.gateway, timing: browserTiming, kv: deps.kv, ...(deps.writeDebounceMs === undefined ? {} : { writeDebounceMs: deps.writeDebounceMs }), ...(deps.policy === undefined ? {} : { policy: deps.policy }) });
  return { data, durable: deps.durable, storage: deps.storage, sync };
}

/** What the browser lets the runtime do besides storing data; replaced in tests. */
export interface BrowserHooks {
  /** Another tab upgraded the database, so this tab's connection is closed: start over on the new version. */
  readonly reload: () => void;
}

/**
 * IndexedDB when the browser has it; otherwise memory, which the interface declares because a reload loses everything.
 * A database that exists but must not be touched (written by a newer build, or locked by another tab) is NOT a reason to
 * fall back to memory: the data is on disk and would become invisible while the screen says «not saved». It fails the
 * start instead, with a code the screen turns into a clear message.
 */
async function openLocalStore(hooks: BrowserHooks): Promise<{ readonly store: LocalStore; readonly durable: boolean }> {
  try {
    if (typeof indexedDB === "undefined") throw new Error("IndexedDB is not available");
    return { store: await openIndexedDbStore(DATABASE_NAME, { localOnly: LOCAL_ONLY_COLLECTIONS }, { onClosed: () => hooks.reload() }), durable: true };
  } catch (error) {
    if (error instanceof StoreOpenError) throw error;
    return { store: createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS }), durable: false };
  }
}

/** The app start: local archive, Supabase from the build configuration, and the browser events that trigger a sync. */
export async function startBrowserRuntime(env: ImportMetaEnv, hooks: BrowserHooks = { reload: () => window.location.reload() }): Promise<AppRuntime> {
  const { store, durable } = await openLocalStore(hooks);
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
