import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import type { StoredRecord } from "@sinew/data";
import { useSyncSnapshot } from "./AppData";
import type { AppRuntime } from "./types";

export type CollectionState =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly records: readonly StoredRecord[] }
  | { readonly status: "failed"; readonly message: string };

/**
 * The live records of one collection (tombstones hidden). It reads again after every local write and whenever a
 * sync finishes, so a change made on another device appears without a reload. Screens turn the records into domain
 * values through the bridges of `@sinew/data` (`foodFromData`, ...), which quarantine what cannot be read.
 */
export function useCollection(runtime: AppRuntime, collection: string): CollectionState {
  const [state, setState] = useState<CollectionState>({ status: "loading" });
  const { lastSyncedAt } = useSyncSnapshot(runtime);
  const latest = useRef(0);

  const load = useCallback(() => {
    const ticket = ++latest.current;
    runtime.data.store.list(collection).then(
      (records) => ticket === latest.current && startTransition(() => setState({ status: "ready", records })),
      (cause: unknown) => ticket === latest.current && setState({ status: "failed", message: cause instanceof Error ? cause.message : String(cause) }),
    );
  }, [runtime, collection]);

  useEffect(() => {
    load();
    const stop = runtime.data.store.onLocalWrite(load);
    return () => {
      stop();
      latest.current++;
    };
  }, [runtime, load, lastSyncedAt]);

  return state;
}
