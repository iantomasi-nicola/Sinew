import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { AppRuntime } from "../../data/types";
import { readCredentials, type IcuCredentials } from "./credentials";
import { useIcuClient } from "./IcuClientContext";
import { getIcuStatus, subscribeIcuStatus, type IcuStatus } from "./state";
import type { IcuSyncOutcome } from "./sync";

export function useIcuStatus(): IcuStatus {
  return useSyncExternalStore(subscribeIcuStatus, getIcuStatus);
}

/** Reads intervals.icu now (joining a read already running). */
export function useSyncNow(runtime: AppRuntime): () => Promise<IcuSyncOutcome> {
  const client = useIcuClient();
  return useCallback(async () => (await import("./sync")).runIcuSync({ runtime, client, now: () => runtime.data.ctx.now(), online: () => navigator.onLine !== false }), [runtime, client]);
}

export type CredentialsState = { readonly phase: "loading" } | { readonly phase: "unreadable" } | { readonly phase: "ready"; readonly credentials: IcuCredentials | null };

/** What this device holds, read each time `reload` is called (after saving or deleting). */
export function useCredentials(runtime: AppRuntime): { readonly state: CredentialsState; readonly reload: () => Promise<void> } {
  const [state, setState] = useState<CredentialsState>({ phase: "loading" });
  const reload = useCallback(async (): Promise<void> => {
    try {
      setState({ phase: "ready", credentials: await readCredentials(runtime.data.store) });
    } catch {
      setState({ phase: "unreadable" });
    }
  }, [runtime]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { state, reload };
}
