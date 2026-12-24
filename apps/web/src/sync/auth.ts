import { err, ok, type Result } from "@sinew/domain";
import type { SupabaseRpcClient } from "@sinew/sync";
import { z } from "zod";
import type { AuthFailure } from "../data/types";
import type { FunctionsClient } from "./functions";
import type { StorageClient } from "./storage";

/** Where the build says the cloud is. Both values are public by design (project URL and publishable key). */
export interface SupabaseConfig {
  readonly url: string;
  readonly key: string;
}

const ConfigSchema = z.object({
  url: z.url().refine((u) => u.startsWith("https://") || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(u), "https or a local address"),
  key: z.string().min(1),
});

/** `null` when either value is missing or unusable: the app then runs local-only, and says so. */
export function parseSupabaseConfig(env: { readonly url?: string | undefined; readonly key?: string | undefined }): SupabaseConfig | null {
  const parsed = ConfigSchema.safeParse({ url: env.url?.trim(), key: env.key?.trim() });
  return parsed.success ? parsed.data : null;
}

export interface AuthSession {
  readonly userId: string;
  readonly email: string;
  /** Authenticated as that user: the sync transport calls `rpc` on it. */
  readonly client: SupabaseRpcClient;
  /** The same account's file storage (product photos, ADR 0009). Absent in fakes that do not need it. */
  readonly storage?: StorageClient;
  /** The same account's Edge Functions (reading a recipe page on the server). Absent in fakes that do not need it. */
  readonly functions?: FunctionsClient;
}

/** Account operations, so the service never sees supabase-js and tests use a fake. */
export interface AuthGateway {
  /** The session saved on this device, if any. Cheap when there is none: supabase-js is not even loaded. */
  restore(): Promise<AuthSession | null>;
  signIn(email: string, password: string): Promise<Result<AuthSession, AuthFailure>>;
  /** Ends the session on this device only (never the other devices'). Always clears it locally, even offline. */
  signOut(): Promise<void>;
  /** Called when the session ends without the user asking for it (the refresh failed, or it was revoked). */
  onSessionLost(listener: () => void): () => void;
}

export const AUTH_STORAGE_KEY = "sinew.auth";

type SupabaseModule = typeof import("@supabase/supabase-js");

/** The client with its type as supabase-js infers it for an untyped database (what `SupabaseRpcClient` accepts). */
function build(sdk: SupabaseModule, config: SupabaseConfig, storage: Storage | null) {
  return sdk.createClient(config.url, config.key, {
    auth: { storageKey: AUTH_STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, ...(storage === null ? {} : { storage }) },
  });
}
type Client = ReturnType<typeof build>;

/** The part of supabase-js's saved session this app needs; the rest is the library's own business. */
const StoredSessionSchema = z.object({ user: z.object({ id: z.string().min(1), email: z.string().optional() }) });

interface Deps {
  readonly load?: () => Promise<SupabaseModule>;
  /** Where supabase-js keeps the session; `null` when the browser blocks storage. */
  readonly storage?: Storage | null;
  /** How long `restore` waits for a token renewal before it carries on with the saved session (offline start). */
  readonly restoreTimeoutMs?: number;
}

function browserStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export function createSupabaseGateway(config: SupabaseConfig, deps: Deps = {}): AuthGateway {
  const load = deps.load ?? (() => import("@supabase/supabase-js"));
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const restoreTimeoutMs = deps.restoreTimeoutMs ?? 3_000;
  let module: SupabaseModule | null = null;
  let client: Client | null = null;
  let leaving = false;
  const listeners = new Set<() => void>();

  async function open(): Promise<{ readonly sdk: SupabaseModule; readonly client: Client }> {
    module ??= await load();
    if (client === null) {
      const created = build(module, config, storage);
      created.auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT" && !leaving) for (const listener of listeners) listener();
      });
      client = created;
    }
    return { sdk: module, client };
  }

  function readSaved(): { readonly userId: string; readonly email: string } | null {
    try {
      const raw = storage?.getItem(AUTH_STORAGE_KEY) ?? null;
      if (raw === null) return null;
      const parsed = StoredSessionSchema.safeParse(JSON.parse(raw));
      return parsed.success ? { userId: parsed.data.user.id, email: parsed.data.user.email ?? "" } : null;
    } catch {
      return null;
    }
  }

  return {
    async restore() {
      const saved = readSaved();
      if (saved === null) return null;
      const { sdk, client: c } = await open();
      // An expired token is renewed first, and offline that retries for a long time: after a short wait carry on with what is saved.
      const waited = await Promise.race([c.auth.getSession(), new Promise<"late">((resolve) => setTimeout(() => resolve("late"), restoreTimeoutMs))]);
      if (waited === "late") return { ...saved, client: c, storage: c.storage, functions: c.functions };
      const { data, error } = waited;
      if (data.session !== null) return { userId: data.session.user.id, email: data.session.user.email ?? saved.email, client: c, storage: c.storage, functions: c.functions };
      // Offline with an expired token: the renewal cannot happen yet, but the session is still there. Stay signed in
      // (the sync reports «offline») instead of showing a signed-out device that is in fact linked.
      if (error !== null && sdk.isAuthRetryableFetchError(error)) return { ...saved, client: c, storage: c.storage, functions: c.functions };
      return null;
    },

    async signIn(email, password) {
      const { sdk, client: c } = await open();
      const { data, error } = await c.auth.signInWithPassword({ email, password });
      if (error === null && data.session !== null) return ok({ userId: data.user.id, email: data.user.email ?? email, client: c, storage: c.storage, functions: c.functions });
      if (error === null) return err({ code: "unknown", message: "no session returned" });
      if (sdk.isAuthRetryableFetchError(error)) return err({ code: "network", message: error.message });
      if (error.code === "invalid_credentials" || (error.status === 400 && /invalid login credentials/i.test(error.message))) return err({ code: "invalid-credentials", message: error.message });
      if (error.status === 429 || error.code === "over_request_rate_limit") return err({ code: "rate-limited", message: error.message });
      return err({ code: "unknown", message: error.message });
    },

    async signOut() {
      leaving = true;
      try {
        if (client !== null) await client.auth.signOut({ scope: "local" }).catch(() => undefined);
        // A failed network call leaves the session saved (supabase-js reads it from storage on every call): remove it by hand.
        try {
          storage?.removeItem(AUTH_STORAGE_KEY);
        } catch {
          // Blocked storage holds nothing to remove.
        }
      } finally {
        leaving = false;
      }
    },

    onSessionLost(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
