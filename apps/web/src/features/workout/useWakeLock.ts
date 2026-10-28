import { useEffect } from "react";

/**
 * Keeps the screen on while `active` (Screen Wake Lock, where the browser has it). The browser drops the lock when the page
 * is hidden, so it is asked for again when the page comes back. Every call is guarded: no support or a refusal is not an error.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let sentinel: WakeLockSentinel | null = null;
    let stopped = false;

    async function acquire(): Promise<void> {
      try {
        if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
        const lock = await navigator.wakeLock.request("screen");
        if (stopped) await lock.release();
        else sentinel = lock;
      } catch {
        // Refused (battery saver, no permission): the screen may dim, the workout goes on.
      }
    }

    const onVisible = (): void => {
      if (document.visibilityState === "visible") void acquire();
    };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      try {
        void sentinel?.release();
      } catch {
        // Already released.
      }
      sentinel = null;
    };
  }, [active]);
}
