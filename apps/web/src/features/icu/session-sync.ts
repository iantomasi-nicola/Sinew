import { commitRecords, expiredRemovals, REMOVED_ACTIVITIES_COLLECTION, removalChange, sessionFromData, type IcuRecords } from "@sinew/data";
import { planRemovals, type IsoDate, type RemovalPlan, type SyncedSession } from "@sinew/domain";
import type { AppRuntime } from "../../data/types";
import type { IcuClient } from "./client";
import { ACTIVITIES } from "./collections";
import type { IcuCredentials } from "./credentials";
import { NO_REMOVALS, setRemovals } from "./removals";
import { linkedSessions } from "./session-actions";

/*
  After a read: the sessions intervals.icu no longer has (Q3 b). The rules are in the domain (`planRemovals`); here they get their inputs, and
  one more proof before anything goes: the list of intervals.icu may be cut short without saying so, so each missing session is also asked for by
  its own id, and only «not found» for EVERY one of them lets them go. Any other answer means «I cannot be sure»: nothing is removed.
*/

export interface RemovalDeps {
  readonly runtime: AppRuntime;
  readonly client: IcuClient;
  readonly credentials: IcuCredentials;
  readonly read: Pick<IcuRecords, "activityIds" | "activitiesComplete">;
  readonly window: Readonly<{ from: IsoDate; to: IsoDate }>;
  readonly now: number;
  readonly signal?: AbortSignal | undefined;
}

async function plan({ runtime, read, window }: RemovalDeps): Promise<RemovalPlan> {
  const { store } = runtime.data;
  const [rows, linkedIds] = await Promise.all([store.list(ACTIVITIES), linkedSessions(store)]);
  const sessions = rows.flatMap((r): SyncedSession[] => {
    const made = sessionFromData(r.data);
    return made.ok ? [made.value] : [];
  });
  return planRemovals({ sessions, linkedIds, remoteIds: read.activityIds, complete: read.activitiesComplete, window });
}

const missing = (p: RemovalPlan): readonly SyncedSession[] => (p.kind === "apply" || p.kind === "confirm" ? [...p.remove, ...p.keep] : []);

/** Forgets what can no longer be brought back. */
async function forgetExpired({ runtime, now }: RemovalDeps): Promise<void> {
  const { store, ctx } = runtime.data;
  const held = await store.list(REMOVED_ACTIVITIES_COLLECTION);
  if (held.length === 0) return;
  const removes = expiredRemovals(held, new Set((await store.list(ACTIVITIES)).map((r) => r.id)), now);
  if (removes.length > 0) await commitRecords(ctx, { puts: [], removes });
}

/** Takes away what is certainly gone, and answers with the ids that were removed. Never throws the read away: in doubt it says so. */
export async function syncRemovals(deps: RemovalDeps): Promise<readonly string[]> {
  await forgetExpired(deps);
  const first = await plan(deps);
  if (first.kind === "confirm") {
    setRemovals({ kind: "confirm", ids: missing(first).map((s) => s.activity.id) });
    return [];
  }
  if (first.kind !== "apply") {
    setRemovals({ kind: first.kind, ids: [] });
    return [];
  }
  const gone = new Set<string>();
  for (const session of missing(first)) {
    const answer = await deps.client.exists(deps.credentials, session.activity.externalId ?? "", deps.signal);
    if (!answer.ok || answer.value) {
      setRemovals({ kind: "incomplete", ids: [] });
      return [];
    }
    gone.add(session.activity.id);
  }
  // The checks took a while: decide again on what is stored now (the person may have changed or linked one meanwhile).
  const now = await plan(deps);
  if (now.kind !== "apply" || missing(now).some((s) => !gone.has(s.activity.id))) return [];
  const written = await commitRecords(deps.runtime.data.ctx, removalChange(now, deps.now));
  setRemovals(NO_REMOVALS);
  return written.ok ? now.remove.map((s) => s.activity.id) : [];
}
