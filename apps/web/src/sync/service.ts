import { err, ok, type Result } from "@sinew/domain";
import { createSupabaseTransport, LinkFlow, SyncEngine, type LinkChoice, type LinkError, type LinkStateStore, type SavedLink, type SyncedData, type SyncPolicy, type SyncTiming } from "@sinew/sync";
import { z } from "zod";
import type { AppliedSummary, AuthFailure, SyncService, SyncSnapshot } from "../data/types";
import type { AuthGateway, AuthSession } from "./auth";
import type { KeyValue } from "./browser";

const SavedLinkSchema = z.union([
  z.object({ phase: z.literal("unlinked") }),
  z.object({ phase: z.enum(["linked", "synced"]), choice: z.enum(["merge", "use-cloud", "use-local"]), restorePointId: z.string().min(1) }),
]);
const StoredLinkSchema = z.object({ userId: z.string().min(1), link: SavedLinkSchema });

export const LINK_STORAGE_KEY = "sinew.link";

/**
 * Where the first-access state survives a restart. It is kept per user: another account signing in on this device
 * finds it unlinked and chooses again, so one person's data is never pushed into another person's cloud.
 */
export function createLinkStore(kv: KeyValue, userId: string): LinkStateStore {
  return {
    async load() {
      const raw = kv.get(LINK_STORAGE_KEY);
      if (raw === null) return null;
      try {
        const parsed = StoredLinkSchema.safeParse(JSON.parse(raw));
        return parsed.success && parsed.data.userId === userId ? (parsed.data.link as SavedLink) : null;
      } catch {
        return null;
      }
    },
    async save(state) {
      kv.set(LINK_STORAGE_KEY, JSON.stringify({ userId, link: state }));
    },
  };
}

export interface ServiceDeps {
  readonly data: SyncedData;
  /** `null`: the build has no Supabase configuration, the app is local-only. */
  readonly gateway: AuthGateway | null;
  readonly timing: SyncTiming;
  readonly kv: KeyValue;
  /** Retry and timeout settings; the engine's defaults when omitted. */
  readonly policy?: Partial<SyncPolicy>;
  /** After a local write the sync waits this long for more writes before it runs. */
  readonly writeDebounceMs?: number;
}

interface Live {
  readonly session: AuthSession;
  readonly engine: SyncEngine;
  readonly link: LinkFlow;
  readonly stop: () => void;
}

const SIGNED_OUT: SyncSnapshot = { configured: true, auth: "signed-out", email: null, link: null, preview: null, engine: null, lastSyncedAt: null, busy: false, applied: null };

/** Account, first link and sync as one observable object; the screens read `getSnapshot()` and call the actions. */
export function createSyncService(deps: ServiceDeps): SyncService {
  const debounceMs = deps.writeDebounceMs ?? 2_000;
  const listeners = new Set<() => void>();
  let snapshot: SyncSnapshot = deps.gateway === null ? { ...SIGNED_OUT, configured: false } : { ...SIGNED_OUT, auth: "checking" };
  let live: Live | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function publish(next: Partial<SyncSnapshot>): void {
    if (disposed) return;
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  }

  const linkPhase = (flow: LinkFlow): SyncSnapshot["link"] => flow.current().phase;

  async function enter(session: AuthSession): Promise<void> {
    const transport = createSupabaseTransport(session.client);
    const engine = new SyncEngine(deps.data, transport, deps.timing, deps.policy);
    const link = await LinkFlow.open({ local: deps.data, transport, engine, timing: deps.timing, saved: createLinkStore(deps.kv, session.userId) });
    const stopStatus = engine.subscribe((status) => publish(status.state === "idle" && status.lastSyncedAt !== null ? { engine: status, lastSyncedAt: status.lastSyncedAt } : { engine: status }));
    const stopWrites = deps.data.store.onLocalWrite(() => {
      clearTimeout(timer);
      timer = setTimeout(() => void syncNow(), debounceMs);
    });
    live = {
      session,
      engine,
      link,
      stop: () => {
        stopStatus();
        stopWrites();
        clearTimeout(timer);
        engine.dispose();
      },
    };
    publish({ auth: "signed-in", email: session.email, link: linkPhase(link), preview: null, engine: engine.status(), applied: null });
    void syncNow();
  }

  function leave(): void {
    live?.stop();
    live = null;
    publish({ ...SIGNED_OUT, busy: false });
  }

  async function syncNow(): Promise<void> {
    const current = live;
    if (current === null || disposed) return;
    const phase = linkPhase(current.link);
    if (phase !== "linked" && phase !== "synced") return;
    await current.link.sync();
    // The engine reports its own status; the link phase moves to «synced» after the first success.
    if (live === current) publish({ link: linkPhase(current.link) });
  }

  async function guarded<T>(work: () => Promise<T>): Promise<T> {
    publish({ busy: true });
    try {
      return await work();
    } finally {
      publish({ busy: false });
    }
  }

  deps.gateway?.onSessionLost(() => leave());
  // A session saved on this device resumes by itself; until it is known the account reads «checking».
  deps.gateway
    ?.restore()
    .then((session) => (session === null ? publish({ auth: "signed-out" }) : enter(session)))
    .catch(() => publish({ auth: "signed-out" }));

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async signIn(email, password) {
      const gateway = deps.gateway;
      if (gateway === null) return err({ code: "unconfigured", message: "no Supabase configuration" });
      return guarded(async (): Promise<Result<void, AuthFailure>> => {
        const result = await gateway.signIn(email, password);
        if (!result.ok) return result;
        await enter(result.value);
        return ok(undefined);
      });
    },

    async signOut() {
      await deps.gateway?.signOut();
      leave();
    },

    async beginLink() {
      const current = live;
      if (current === null) return err({ code: "wrong-phase", phase: "unlinked" } satisfies LinkError);
      return guarded(async () => {
        const preview = await current.link.begin();
        if (live === current) publish({ link: linkPhase(current.link), preview: preview.ok ? preview.value : null });
        return preview;
      });
    },

    async applyLink(choice: LinkChoice, confirmed: boolean): Promise<Result<AppliedSummary, LinkError>> {
      const current = live;
      if (current === null) return err({ code: "wrong-phase", phase: "unlinked" });
      const destructive = choice !== "merge";
      if (destructive && !confirmed) return err({ code: "not-confirmed" });
      return guarded(async () => {
        const applied = await (choice === "merge" ? current.link.merge() : choice === "use-cloud" ? current.link.useCloud({ confirm: true }) : current.link.useLocal({ confirm: true }));
        if (!applied.ok) return applied;
        const summary: AppliedSummary = { choice, restorePointId: applied.value.restorePointId, syncFailure: applied.value.sync.ok ? null : applied.value.sync.error };
        if (live === current) publish({ link: linkPhase(current.link), preview: null, applied: summary });
        return ok(summary);
      });
    },

    async undoLink() {
      const current = live;
      if (current === null) return err({ code: "wrong-phase", phase: "unlinked" });
      return guarded(async () => {
        const undone = await current.link.undo();
        if (undone.ok && live === current) publish({ link: linkPhase(current.link), preview: null, applied: null });
        return undone;
      });
    },

    syncNow,

    functionsClient: () => (live === null ? null : (live.session.functions ?? null)),

    storageSession() {
      if (live === null || live.session.storage === undefined) return null;
      // Photos follow the same promise as the records: nothing leaves before the person has chosen how to link this device.
      const phase = linkPhase(live.link);
      if (phase !== "linked" && phase !== "synced") return null;
      const { userId, storage, client } = live.session;
      return { userId, storage, photoStatus: () => client.rpc("photo_storage_status", {}) };
    },

    dispose() {
      live?.stop();
      live = null;
      disposed = true;
      listeners.clear();
    },
  };
}
