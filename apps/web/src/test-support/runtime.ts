import { LOCAL_ONLY_COLLECTIONS, createMemoryStore, type LocalStore, type StoragePort } from "@sinew/data";
import { err, ok, type Result } from "@sinew/domain";
import type { AuthFailure, AppRuntime } from "../data/types";
import { createRuntime } from "../data/runtime";
import type { StorageAlert } from "../data/storage-alert";
import type { AuthGateway, AuthSession } from "../sync/auth";
import type { KeyValue } from "../sync/browser";
import type { FunctionsClient } from "../sync/functions";
import type { StorageClient } from "../sync/storage";
import { FakeCloud } from "./fake-cloud";

export const TEST_ACCOUNT = { userId: "11111111-1111-4111-8111-111111111111", email: "atleta@example.test", password: "correct horse battery" } as const;

/** An account service that knows one user and talks to a `FakeCloud`; no supabase-js, no network. */
export class FakeGateway implements AuthGateway {
  private session: AuthSession | null = null;
  private readonly lost = new Set<() => void>();
  failNextSignIn: AuthFailure | null = null;

  constructor(
    private readonly cloud: FakeCloud,
    signedIn = false,
    private readonly storage?: StorageClient,
    private readonly functions?: FunctionsClient,
  ) {
    if (signedIn) this.session = this.sessionOf();
  }

  private sessionOf(): AuthSession {
    return { userId: TEST_ACCOUNT.userId, email: TEST_ACCOUNT.email, client: this.cloud.client, ...(this.storage === undefined ? {} : { storage: this.storage }), ...(this.functions === undefined ? {} : { functions: this.functions }) };
  }

  restore = async (): Promise<AuthSession | null> => this.session;

  signIn = async (email: string, password: string): Promise<Result<AuthSession, AuthFailure>> => {
    if (this.failNextSignIn !== null) {
      const failure = this.failNextSignIn;
      this.failNextSignIn = null;
      return err(failure);
    }
    if (email !== TEST_ACCOUNT.email || password !== TEST_ACCOUNT.password) return err({ code: "invalid-credentials", message: "Invalid login credentials" });
    this.session = this.sessionOf();
    return ok(this.session);
  };

  signOut = async (): Promise<void> => {
    this.session = null;
  };

  onSessionLost = (listener: () => void): (() => void) => {
    this.lost.add(listener);
    return () => this.lost.delete(listener);
  };

  /** The session ends on its own (refresh failed). */
  expire(): void {
    this.session = null;
    for (const listener of this.lost) listener();
  }
}

export function memoryKeyValue(): KeyValue {
  const map = new Map<string, string>();
  return { get: (key) => map.get(key) ?? null, set: (key, value) => void map.set(key, value) };
}

/** A storage port that answers like a browser that already keeps the data. */
export const persistentPort: StoragePort = {
  persisted: async () => true,
  persist: async () => true,
  estimate: async () => ({ usage: 1_000, quota: 1_000_000 }),
};

export interface TestRuntime {
  readonly runtime: AppRuntime;
  readonly cloud: FakeCloud;
  readonly gateway: FakeGateway | null;
  readonly store: LocalStore;
  readonly kv: KeyValue;
}

/** The real data layer over a memory store and a fake cloud, as the screens and the service tests see it. */
export async function createTestRuntime(
  options: { readonly cloud?: FakeCloud; readonly configured?: boolean; readonly signedIn?: boolean; readonly durable?: boolean; readonly store?: LocalStore; readonly kv?: KeyValue; readonly storage?: StorageClient; readonly functions?: FunctionsClient; readonly alert?: StorageAlert } = {},
): Promise<TestRuntime> {
  const cloud = options.cloud ?? new FakeCloud();
  const gateway = options.configured === false ? null : new FakeGateway(cloud, options.signedIn ?? false, options.storage, options.functions);
  const store = options.store ?? createMemoryStore({ localOnly: LOCAL_ONLY_COLLECTIONS });
  const kv = options.kv ?? memoryKeyValue();
  const runtime = await createRuntime({ store, durable: options.durable ?? true, gateway, kv, storage: persistentPort, ...(options.alert === undefined ? {} : { alert: options.alert }), writeDebounceMs: 10, policy: { baseDelayMs: 1, maxDelayMs: 2 } });
  return { runtime, cloud, gateway, store, kv };
}
