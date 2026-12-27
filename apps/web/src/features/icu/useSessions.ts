import { REMOVED_ACTIVITIES_COLLECTION, removedSessionFromData, sessionFromData, type RemovedSession } from "@sinew/data";
import { canRestore, conflictFields, type SyncedSession } from "@sinew/domain";
import { useEffect, useMemo, useState } from "react";
import { useAppData } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { ACTIVITIES } from "./collections";
import { getRemovals } from "./removals";

export interface SharedSessions {
  /** Every session stored here by id, with what the person changed. */
  readonly byId: ReadonlyMap<string, SyncedSession>;
  readonly conflicts: readonly SyncedSession[];
  /** The ones that can still be brought back, newest removal first. */
  readonly removed: readonly RemovedSession[];
}
export type SharedSessionsState = { readonly status: "loading" } | { readonly status: "failed" } | { readonly status: "ready"; readonly sessions: SharedSessions };

/** Newest first. */
export const byDay = (a: SyncedSession, b: SyncedSession): number => (a.activity.day < b.activity.day ? 1 : a.activity.day > b.activity.day ? -1 : (b.activity.startMinute ?? 0) - (a.activity.startMinute ?? 0));

const parse = (data: unknown): readonly SyncedSession[] => {
  const made = sessionFromData(data);
  return made.ok ? [made.value] : [];
};
const inConflict = (s: SyncedSession): boolean => conflictFields(s).length > 0;

/** The sessions shared with intervals.icu, live. A row the bridge refuses is already reported by the list of the activities. */
export function useSessions(runtime: AppRuntime): SharedSessionsState {
  const activities = useCollection(runtime, ACTIVITIES);
  const removed = useCollection(runtime, REMOVED_ACTIVITIES_COLLECTION);
  return useMemo<SharedSessionsState>(() => {
    if (activities.status === "failed" || removed.status === "failed") return { status: "failed" };
    if (activities.status !== "ready" || removed.status !== "ready") return { status: "loading" };
    const sessions = activities.records.flatMap((r) => parse(r.data));
    const byId = new Map(sessions.map((s) => [s.activity.id, s]));
    const now = runtime.data.ctx.now();
    const held = removed.records.flatMap((r): readonly RemovedSession[] => {
      const made = removedSessionFromData(r.data);
      return made.ok && canRestore(made.value.removedAt, now) && !byId.has(r.id) ? [made.value] : [];
    });
    return {
      status: "ready",
      sessions: { byId, conflicts: sessions.filter(inConflict).sort(byDay), removed: held.sort((a, b) => b.removedAt - a.removedAt || byDay(a.session, b.session)) },
    };
  }, [activities, removed, runtime]);
}

export interface ToDecide {
  readonly conflicts: number;
  readonly gone: number;
}
const NOTHING: ToDecide = { conflicts: 0, gone: 0 };

/** How many choices wait for the person, for the places that only point there (Settings, search-and-go). Read once when they open; `null` until known, nothing when the archive cannot be read. */
export function useToDecide(): ToDecide | null {
  const state = useAppData();
  const runtime = state.phase === "ready" ? state.runtime : null;
  const [count, setCount] = useState<ToDecide | null>(null);
  useEffect(() => {
    if (runtime === null) return;
    let current = true;
    void runtime.data.store.list(ACTIVITIES).then(
      (rows) => current && setCount({ conflicts: rows.flatMap((r) => parse(r.data)).filter(inConflict).length, gone: getRemovals().ids.length }),
      () => current && setCount(NOTHING),
    );
    return () => {
      current = false;
    };
  }, [runtime]);
  return state.phase === "failed" ? NOTHING : count;
}
