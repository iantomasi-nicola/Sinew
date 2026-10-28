import type { AppRuntime } from "../../data/types";
import { createFetchIcuClient, type IcuClient } from "./client";
import { getIcuStatus, type IcuState } from "./state";
import { REFRESH_MS, runIcuSync } from "./sync";

/** After any attempt, success or not, the automatic read waits at least this long: a failing network is not hammered. */
export const RETRY_PAUSE_MS = 60_000;

/** Whether the automatic read is due: never read, or the last good read is older than 30 minutes, and no attempt in the last minute. */
export function isDue(state: Pick<IcuState, "lastOkAt" | "lastAttemptAt">, now: number): boolean {
  if (state.lastAttemptAt !== null && now - state.lastAttemptAt < RETRY_PAUSE_MS) return false;
  return state.lastOkAt === null || now - state.lastOkAt >= REFRESH_MS;
}

export interface AutoSyncDeps {
  readonly client?: IcuClient;
  readonly now?: () => number;
  readonly online?: () => boolean;
}

/**
 * Reads intervals.icu when the app opens and again every 30 minutes while it is open and visible, and when the
 * network or the screen comes back. Without credentials it does nothing. Returns the function that stops it.
 * It loads on demand after the first paint, so the first download does not carry it.
 */
export function startIcuAutoSync(runtime: AppRuntime, deps: AutoSyncDeps = {}): () => void {
  const client = deps.client ?? createFetchIcuClient({ fetch: (input, init) => globalThis.fetch(input, init) });
  const now = deps.now ?? ((): number => Date.now());
  const online = deps.online ?? ((): boolean => navigator.onLine !== false);
  const tick = (): void => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (!isDue(getIcuStatus().state, now())) return;
    void runIcuSync({ runtime, client, now, online });
  };
  const onVisible = (): void => {
    if (document.visibilityState === "visible") tick();
  };
  tick();
  const timer = setInterval(tick, REFRESH_MS);
  window.addEventListener("online", tick);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearInterval(timer);
    window.removeEventListener("online", tick);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
