import type { SyncTiming } from "@sinew/sync";

/** Real timers for the sync engine; the engine itself never touches the clock, `setTimeout` or `Math.random`. */
export const browserTiming: SyncTiming = {
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  async withDeadline(work, ms) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<{ readonly done: false }>((resolve) => {
      timer = setTimeout(() => resolve({ done: false }), ms);
    });
    try {
      return await Promise.race([work.then((value) => ({ done: true as const, value })), late]);
    } finally {
      clearTimeout(timer);
    }
  },
  random: () => Math.random(),
};

/** Small synchronous storage for the device's own settings (node id, link state). */
export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** `localStorage` when the browser allows it; otherwise a map that lasts until the page closes, so the app still works. */
export function browserKeyValue(): KeyValue {
  const fallback = new Map<string, string>();
  return {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return fallback.get(key) ?? null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {
        fallback.set(key, value);
      }
    },
  };
}
