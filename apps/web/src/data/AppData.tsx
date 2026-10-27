import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AppRuntime, SyncSnapshot } from "./types";

export type AppDataState =
  | { readonly phase: "loading" }
  | { readonly phase: "ready"; readonly runtime: AppRuntime }
  | { readonly phase: "failed"; readonly message: string };

const AppDataContext = createContext<AppDataState | null>(null);

/**
 * Starts the data layer after the first paint and offers it to every screen. `boot` is the injection point: the app passes
 * the browser one (IndexedDB, Supabase), tests pass a runtime over a memory store and a fake account.
 */
export function DataProvider({ boot, children }: { readonly boot: () => Promise<AppRuntime>; readonly children: ReactNode }) {
  const [state, setState] = useState<AppDataState>({ phase: "loading" });
  // One start per mounted app, even when StrictMode runs the effect twice.
  const started = useRef<Promise<AppRuntime> | null>(null);
  useEffect(() => {
    let current = true;
    started.current ??= boot();
    started.current.then(
      (runtime) => current && setState({ phase: "ready", runtime }),
      (cause: unknown) => current && setState({ phase: "failed", message: cause instanceof Error ? cause.message : String(cause) }),
    );
    return () => {
      current = false;
    };
  }, [boot]);
  return <AppDataContext value={state}>{children}</AppDataContext>;
}

export function useAppData(): AppDataState {
  const value = useContext(AppDataContext);
  if (value === null) throw new Error("useAppData must be used inside DataProvider");
  return value;
}

/** The account and sync picture of a ready runtime, re-rendering on every change. */
export function useSyncSnapshot(runtime: AppRuntime): SyncSnapshot {
  return useSyncExternalStore(runtime.sync.subscribe, runtime.sync.getSnapshot);
}
