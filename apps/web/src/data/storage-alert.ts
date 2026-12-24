import type { LocalStore } from "@sinew/data";

/*
  «The device is out of space», told once, from one place. The store refuses a write whole when the quota is
  exhausted (it throws `StorageFullError`, nothing is half saved); every write of every screen goes through the store,
  so wrapping the store is the single point where that failure is seen. The notice stays up until a write succeeds again.
*/

export interface StorageAlert {
  /** `true` from the moment a write was refused for lack of space until a write succeeds again. */
  readonly getSnapshot: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly report: () => void;
  readonly clear: () => void;
}

export function createStorageAlert(): StorageAlert {
  let full = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean): void => {
    if (next === full) return;
    full = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => full,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    report: () => set(true),
    clear: () => set(false),
  };
}

/** The app's one alert: the shell shows it, the runtime feeds it. */
export const storageAlert: StorageAlert = createStorageAlert();

/** By name, so this file needs no code from the data layer at run time. */
const isFull = (error: unknown): boolean => error instanceof Error && error.name === "StorageFullError";

/** The store methods that change what is on disk: one that succeeds proves there is room again. */
const WRITES: ReadonlySet<string> = new Set(["write", "applyRemote", "quarantine", "removeQuarantine", "replaceAll", "setSecret", "deleteSecret", "markAcknowledged", "restamp", "deleteRestorePoint"]);

/** The same store, reporting to `alert` when a call is refused for lack of space (the error still reaches the caller) and clearing it when a write goes through. */
export function guardStore<S extends LocalStore>(store: S, alert: StorageAlert): S {
  return new Proxy(store, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== "function" || typeof property !== "string") return value;
      return (...args: unknown[]): unknown => {
        const result: unknown = Reflect.apply(value, target, args);
        if (!(result instanceof Promise)) return result;
        return result.then(
          (done: unknown) => {
            if (WRITES.has(property)) alert.clear();
            return done;
          },
          (error: unknown) => {
            if (isFull(error)) alert.report();
            throw error;
          },
        );
      };
    },
  });
}
