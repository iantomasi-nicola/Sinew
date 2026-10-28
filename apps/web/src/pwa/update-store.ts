/** What the update button shows: nothing new known, looking, an update is waiting, or just checked and none. */
export type UpdateState = "idle" | "checking" | "ready" | "uptodate" | "error";

export interface UpdateHooks {
  readonly onNeedRefresh: () => void;
  readonly onRegisteredSW: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
  readonly onRegisterError: (error: unknown) => void;
}

/** The service-worker registration, as vite-plugin-pwa's `registerSW` provides it: returns the function that applies the waiting update. */
export type Register = (hooks: UpdateHooks) => (reloadPage?: boolean) => Promise<void>;

export interface UpdateStore {
  readonly getSnapshot: () => UpdateState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Ask the browser for a newer version; the state moves to `ready` if one is waiting. */
  readonly check: () => Promise<void>;
  /** Activate the waiting version and reload. */
  readonly apply: () => Promise<void>;
}

const UPTODATE_SHOWN_MS = 2500;

export function createUpdateStore(register: Register): UpdateStore {
  let state: UpdateState = "idle";
  let registration: ServiceWorkerRegistration | undefined;
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const set = (next: UpdateState): void => {
    if (next === state) return;
    state = next;
    listeners.forEach((listener) => listener());
  };

  const applyUpdate = register({
    onNeedRefresh: () => {
      waiting = true;
      clearTimeout(timer);
      set("ready");
    },
    onRegisteredSW: (_url, reg) => {
      registration = reg;
    },
    onRegisterError: () => set("error"),
  });

  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    check: async () => {
      if (waiting) return set("ready");
      set("checking");
      try {
        await registration?.update();
      } catch {
        return set("error");
      }
      if (waiting) return set("ready");
      set("uptodate");
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (state === "uptodate") set("idle");
      }, UPTODATE_SHOWN_MS);
    },
    apply: () => applyUpdate(true),
  };
}
