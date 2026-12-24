import type { StoragePort } from "@sinew/data";
import type { Result } from "@sinew/domain";
import type { FunctionsClient } from "../sync/functions";
import type { StorageSession } from "../sync/storage";
import type { LinkChoice, LinkError, LinkPreview, SyncedData, SyncFailure, SyncStatus } from "@sinew/sync";

/*
  What the screens see of the data layer. This file only declares types, so importing it costs the initial
  bundle nothing: the data layer itself (IndexedDB, sync, Supabase) loads on demand after the first paint.
*/

export type AuthFailureCode = "invalid-credentials" | "network" | "rate-limited" | "unconfigured" | "unknown";

export interface AuthFailure {
  readonly code: AuthFailureCode;
  readonly message: string;
}

/** What happened when a first-link choice was applied. `syncFailure` is set when the choice is saved but the first sync failed (it is retried). */
export interface AppliedSummary {
  readonly choice: LinkChoice;
  readonly restorePointId: string;
  readonly syncFailure: SyncFailure | null;
}

/** One immutable picture of account, link and sync, replaced (never mutated) on every change. */
export interface SyncSnapshot {
  /** False when the build has no Supabase URL and key: the app is local-only. */
  readonly configured: boolean;
  readonly auth: "checking" | "signed-out" | "signed-in";
  readonly email: string | null;
  /** Where the first-access flow is; `null` while nobody is signed in. */
  readonly link: "unlinked" | "linking" | "linked" | "synced" | null;
  readonly preview: LinkPreview | null;
  readonly engine: SyncStatus | null;
  /** The last successful sync in this session (device clock, epoch ms); kept while the engine is syncing, offline or failed. `null` before the first one. */
  readonly lastSyncedAt: number | null;
  /** An account or link action is running. */
  readonly busy: boolean;
  readonly applied: AppliedSummary | null;
}

export interface SyncService {
  getSnapshot(): SyncSnapshot;
  subscribe(listener: () => void): () => void;
  signIn(email: string, password: string): Promise<Result<void, AuthFailure>>;
  /** Ends the session on this device only. Local data stays. */
  signOut(): Promise<void>;
  /** Count local and cloud records; writes nothing. */
  beginLink(): Promise<Result<LinkPreview, LinkError>>;
  /** `confirmed` must be true for the two choices that replace data. */
  applyLink(choice: LinkChoice, confirmed: boolean): Promise<Result<AppliedSummary, LinkError>>;
  /** Back to the local data as it was before the last choice. */
  undoLink(): Promise<Result<void, LinkError>>;
  /** Sync now if the device is linked; otherwise nothing to do. */
  syncNow(): Promise<void>;
  /** The file storage of the account this device is linked to, or `null` while signed out, not linked yet or local-only. */
  storageSession(): StorageSession | null;
  /** The signed-in account's Edge Functions, or `null` while signed out or local-only. */
  functionsClient(): FunctionsClient | null;
  dispose(): void;
}

export interface AppRuntime {
  readonly data: SyncedData;
  /** False when IndexedDB is unavailable and the data lives in memory only (lost on reload). */
  readonly durable: boolean;
  readonly storage: StoragePort;
  readonly sync: SyncService;
}
