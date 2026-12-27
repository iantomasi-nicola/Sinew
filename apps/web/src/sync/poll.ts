import type { AppRuntime } from "../data/types";

/** How often an open, visible page asks the server for what the other devices wrote. The protocol is unchanged: it is the same sync, started on a timer. */
export const CHECK_MS = 120_000;
/** After «too many requests» the engine waits for the next cycle; this starts one earlier, once. */
export const RATE_LIMIT_RETRY_MS = 75_000;

export interface PollDeps {
  readonly visible?: () => boolean;
  readonly online?: () => boolean;
}

/**
 * A device left open receives the records and photos of the others without being touched (SNW-2402), and recovers by itself from a
 * rate limit (SNW-5804). Only while the page is visible and online, only when the device is linked, and never on top of a running sync.
 * Returns the function that stops it. It loads after the first screen, so the first download does not carry it.
 */
export function startSyncPolling(runtime: AppRuntime, deps: PollDeps = {}): () => void {
  const visible = deps.visible ?? ((): boolean => typeof document === "undefined" || document.visibilityState !== "hidden");
  const online = deps.online ?? ((): boolean => typeof navigator === "undefined" || navigator.onLine !== false);
  let retry: ReturnType<typeof setTimeout> | undefined;

  const ready = (): boolean => {
    const snapshot = runtime.sync.getSnapshot();
    const linked = snapshot.link === "linked" || snapshot.link === "synced";
    return snapshot.auth === "signed-in" && linked && snapshot.engine?.state !== "syncing" && visible() && online();
  };
  const tick = (): void => {
    if (ready()) void runtime.sync.syncNow();
  };

  const timer = setInterval(tick, CHECK_MS);
  const stopListening = runtime.sync.subscribe(() => {
    const engine = runtime.sync.getSnapshot().engine;
    if (engine?.state !== "error" || engine.failure.code !== "rate-limited") {
      if (engine?.state !== "error") {
        clearTimeout(retry);
        retry = undefined;
      }
      return;
    }
    if (retry !== undefined) return;
    retry = setTimeout(() => {
      retry = undefined;
      tick();
    }, RATE_LIMIT_RETRY_MS);
  });
  return () => {
    clearInterval(timer);
    clearTimeout(retry);
    stopListening();
  };
}
