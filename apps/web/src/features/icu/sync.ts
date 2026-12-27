import {
  activityFromData,
  canonicalJson,
  dailyStepsToData,
  dailyWellnessFromData,
  icuToRecords,
  mergeSessions,
  plannedWorkoutFromData,
  putRecords,
  weighInFromData,
  type IcuQuarantined,
  type Json,
  type QuarantineEntry,
  type RecordDraft,
  type StoredRecord,
} from "@sinew/data";
import { addDays, type Activity, type DailyWellness, type PlannedWorkout, type WeighIn } from "@sinew/domain";
import type { AppRuntime } from "../../data/types";
import type { IcuClient } from "./client";
import { ACTIVITIES, PLANNED, STEPS, WEIGH_INS, WELLNESS } from "./collections";
import { readCredentials } from "./credentials";
import { todayIso } from "./dates";
import { syncRemovals } from "./session-sync";
import { getIcuStatus, setSyncing, updateIcuState, type Summary, type SyncErrorKind } from "./state";

/*
  One read of intervals.icu, start to end, and nothing else: credentials from the device, the three GET answers, the
  data layer's Zod gate (bad items go to the quarantine with a one-line reason), the domain conversion, and ONE atomic
  write of what is new or different; then the sessions deleted there are taken away here (`session-sync.ts`). Nothing is ever sent to intervals.icu. A second read of the same data writes nothing.
*/

/** How far the reads reach: workouts from two weeks back to four weeks ahead; activities and wellness as far back as chosen (90 days by default, in the settings of intervals.icu). */
export const EVENTS_BACK_DAYS = 14;
export const EVENTS_AHEAD_DAYS = 28;
/** A read newer than this is not repeated when the app opens. */
export const REFRESH_MS = 30 * 60 * 1000;

const MAX_QUARANTINE_LINES = 30;
const MAX_UNTRANSLATED_LINES = 60;
const WRITE_CHUNK = 400;

export type IcuSyncOutcome =
  /** `removed`: the sessions taken away because intervals.icu no longer has them (they can be brought back). */
  | { readonly kind: "done"; readonly summary: Summary; readonly removed: readonly string[] }
  | { readonly kind: "skipped"; readonly reason: "no-credentials" | "offline" }
  | { readonly kind: "failed"; readonly error: SyncErrorKind };

export interface IcuSyncDeps {
  readonly runtime: AppRuntime;
  readonly client: IcuClient;
  readonly now: () => number;
  readonly online: () => boolean;
  readonly signal?: AbortSignal | undefined;
}

const inFlight = new WeakMap<AppRuntime, Promise<IcuSyncOutcome>>();

/** Reads intervals.icu now. A read already running for this runtime is joined, never doubled. */
export function runIcuSync(deps: IcuSyncDeps): Promise<IcuSyncOutcome> {
  const running = inFlight.get(deps.runtime);
  if (running !== undefined) return running;
  const started = read(deps).finally(() => {
    inFlight.delete(deps.runtime);
    setSyncing(false);
  });
  inFlight.set(deps.runtime, started);
  return started;
}

function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** The same bad item read twice is the same quarantine entry. */
function quarantineEntry(item: IcuQuarantined, at: number): QuarantineEntry {
  return { id: `icu-${item.kind}-${fnv(canonicalJson(item.payload) + item.reason)}`, source: "remote", code: "invalid-record", reason: `intervals.icu ${item.kind}: ${item.reason}`.slice(0, 300), payload: item.payload, quarantinedAt: at };
}

function valid<T>(records: readonly StoredRecord[], from: (data: unknown) => { readonly ok: true; readonly value: T } | { readonly ok: false }): T[] {
  const out: T[] = [];
  for (const record of records) {
    const made = from(record.data);
    if (made.ok) out.push(made.value);
  }
  return out;
}

function changed(collection: string, id: string, data: Json, stored: ReadonlyMap<string, Json>): RecordDraft | null {
  const before = stored.get(id);
  return before !== undefined && canonicalJson(before) === canonicalJson(data) ? null : { collection, id, data };
}

function failed(error: SyncErrorKind, now: number): IcuSyncOutcome {
  updateIcuState({ lastAttemptAt: now, lastError: error });
  return { kind: "failed", error };
}

async function read(deps: IcuSyncDeps): Promise<IcuSyncOutcome> {
  const { runtime } = deps;
  const store = runtime.data.store;
  const now = deps.now();

  let credentials;
  try {
    credentials = await readCredentials(store);
  } catch {
    return failed("storage", now);
  }
  if (credentials === null) return { kind: "skipped", reason: "no-credentials" };
  if (!deps.online()) {
    updateIcuState({ lastAttemptAt: now, lastError: "offline" });
    return { kind: "skipped", reason: "offline" };
  }

  setSyncing(true);
  const today = todayIso(now);
  const eventsRange = { oldest: addDays(today, -EVENTS_BACK_DAYS), newest: addDays(today, EVENTS_AHEAD_DAYS) };
  const past = { oldest: addDays(today, -getIcuStatus().state.pastDays), newest: today };
  const answer = await deps.client.read(credentials, { events: eventsRange, past }, deps.signal);
  if (!answer.ok) return failed(answer.error.kind, now);

  try {
    const [planned, activities, steps, weighIns, wellness] = await Promise.all([PLANNED, ACTIVITIES, STEPS, WEIGH_INS, WELLNESS].map((c) => store.list(c)));
    // A workout deleted here stays deleted: its tombstone keeps the event from coming back at the next read.
    const deletedPlannedIds = new Set((await store.list(PLANNED, { includeDeleted: true })).filter((r) => r.deleted).map((r) => r.id));
    const plan: PlannedWorkout[] = valid(planned ?? [], plannedWorkoutFromData);
    const localActivities: Activity[] = valid(activities ?? [], activityFromData);
    const localWeighIns: WeighIn[] = valid(weighIns ?? [], weighInFromData);
    const localWellness: DailyWellness[] = valid(wellness ?? [], dailyWellnessFromData);

    const converted = icuToRecords(answer.value, {
      importWeight: getIcuStatus().state.importWeight,
      // A session recorded here that comes back from intervals.icu is the same session: it is not counted twice.
      ownExternalIds: new Set(localActivities.filter((a) => a.source !== "intervals").map((a) => a.id)),
      plan,
      deletedPlannedIds,
      weighIns: localWeighIns,
      wellness: localWellness,
      window: { from: eventsRange.oldest, to: eventsRange.newest },
    });
    if (!converted.ok) return failed("merge", now);
    const r = converted.value;

    const storedSteps = new Map((steps ?? []).map((x) => [x.id, x.data]));
    // Field by field: what the person changed here stays, the rest follows intervals.icu (Q2 b).
    const activityDrafts = mergeSessions(activities ?? [], r.activities).puts.map((p) => ({ ...p.key, data: p.data }));
    const stepDrafts = r.steps.flatMap((s) => changed(STEPS, s.id, dailyStepsToData(s), storedSteps) ?? []);
    const drafts = [...r.drafts, ...activityDrafts, ...stepDrafts];

    for (let i = 0; i < drafts.length; i += WRITE_CHUNK) {
      const written = await putRecords(
        runtime.data.ctx,
        drafts.slice(i, i + WRITE_CHUNK).map((d) => ({ key: { collection: d.collection, id: d.id }, data: d.data })),
      );
      if (!written.ok) return failed("write", now);
    }
    if (r.quarantined.length > 0) await store.quarantine(r.quarantined.map((q) => quarantineEntry(q, now)));

    const count = (collection: string): number => drafts.filter((d) => d.collection === collection).length;
    const summary: Summary = {
      read: { events: listLength(answer.value.events), activities: listLength(answer.value.activities), wellness: listLength(answer.value.wellness) },
      written: { planned: count(PLANNED), activities: activityDrafts.length, steps: stepDrafts.length, weighIns: count(WEIGH_INS), wellness: count(WELLNESS) },
      quarantinedCount: r.quarantined.length,
      quarantined: r.quarantined.slice(0, MAX_QUARANTINE_LINES).map((q) => ({ kind: q.kind, reason: q.reason.slice(0, 300) })),
      untranslatedCount: r.untranslated.length,
      untranslated: r.untranslated.slice(0, MAX_UNTRANSLATED_LINES).map((u) => ({ kind: u.kind, icuId: u.icuId.slice(0, 64), reason: u.reason, detail: u.detail.slice(0, 300) })),
      conflicts: r.conflicts.length,
      missingRemote: r.missingRemote.length,
    };
    updateIcuState({ lastAttemptAt: now, lastOkAt: now, lastError: null, summary });
    const removed = await syncRemovals({ runtime, client: deps.client, credentials, read: r, window: { from: past.oldest, to: past.newest }, now, signal: deps.signal });
    return { kind: "done", summary, removed };
  } catch {
    return failed("storage", now);
  }
}

const listLength = (value: unknown): number => (Array.isArray(value) ? value.length : 0);
