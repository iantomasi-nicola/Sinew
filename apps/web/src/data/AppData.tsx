import { createContext, startTransition, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AppRuntime, SyncSnapshot } from "./types";

export type AppDataState =
  | { readonly phase: "loading" }
  | { readonly phase: "ready"; readonly runtime: AppRuntime }
  | { readonly phase: "failed"; readonly message: string; readonly code: StartFailure };

/** Why the data layer did not open, when the cause is one the person can act on (see `StoreOpenError`). */
export type StartFailure = "newer-than-code" | "blocked" | "unknown";

/** Read the code of a `StoreOpenError` without importing the data layer, which loads after the first paint. */
function failureOf(cause: unknown): StartFailure {
  if (cause instanceof Error && cause.name === "StoreOpenError") {
    const code = (cause as Error & { code?: unknown }).code;
    if (code === "newer-than-code" || code === "blocked") return code;
  }
  return "unknown";
}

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
      // A transition: the screens that appear with the data render in slices instead of one long task.
      (runtime) => current && startTransition(() => setState({ phase: "ready", runtime })),
      (cause: unknown) => current && setState({ phase: "failed", message: cause instanceof Error ? cause.message : String(cause), code: failureOf(cause) }),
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
