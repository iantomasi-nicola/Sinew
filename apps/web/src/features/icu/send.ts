import { IcuEventSchema, plannedWorkoutFromData, plannedWorkoutToData, putRecords } from "@sinew/data";
import { markSent, pendingSend, type IcuEvent, type IcuUpdate, type IcuUpdateError, type PlannedWorkout } from "@sinew/domain";
import { buildIcuUpdate } from "@sinew/domain/intervals-icu";
import { z } from "zod";
import type { AppRuntime } from "../../data/types";
import type { IcuClient, IcuFetchErrorKind } from "./client";
import type { IcuCredentials } from "./credentials";
import { PLANNED } from "./collections";

/*
  «Send to intervals.icu»: the ONLY path that writes there. Two steps, both explicit:
  1. `prepareSend` reads (GET) how each queued workout is on intervals.icu NOW and asks the domain for the exact body to send
     (only the fields that differ). Nothing is written.
  2. `performSend`, called by the confirm button, sends those bodies one by one and records each success locally.
  Deletions are never sent from here. A workout the domain cannot express (unmapped sport, script) is shown with its reason and left alone.
*/

export type SendProblem = IcuUpdateError["code"] | "gone" | "network";

export type SendItem =
  | Readonly<{ kind: "send"; planned: PlannedWorkout; update: Extract<IcuUpdate, { kind: "create" | "update" }> }>
  | Readonly<{ kind: "aligned"; planned: PlannedWorkout }>
  | Readonly<{ kind: "problem"; planned: PlannedWorkout; problem: SendProblem }>;

export type SendPlanView = Readonly<{ items: readonly SendItem[]; deletions: number }>;

const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

/** The planned workouts on this device, valid ones only. */
export async function readPlan(runtime: AppRuntime): Promise<PlannedWorkout[]> {
  const rows = (await runtime.data.store.list(PLANNED)).filter((r) => !r.deleted);
  const plan: PlannedWorkout[] = [];
  for (const row of rows) {
    const made = plannedWorkoutFromData(row.data);
    if (made.ok) plan.push(made.value);
  }
  return plan;
}

/** How many workouts wait to be sent (for the badge in the hub). */
export const queuedCount = (plan: readonly PlannedWorkout[]): number => {
  const p = pendingSend(plan, []);
  return p.toCreate.length + p.toUpdate.length;
};

function eventOf(raw: unknown): IcuEvent | null {
  const parsed = IcuEventSchema.safeParse(raw);
  if (!parsed.success) return null;
  const e = parsed.data;
  return { id: e.id, category: e.category, start_date_local: e.start_date_local, ...opt("type", e.type), ...opt("name", e.name), ...opt("description", e.description), ...opt("moving_time", e.moving_time) };
}

export type PrepareOutcome = { readonly ok: true; readonly view: SendPlanView } | { readonly ok: false; readonly error: IcuFetchErrorKind };

export async function prepareSend(runtime: AppRuntime, client: IcuClient, credentials: IcuCredentials, signal?: AbortSignal): Promise<PrepareOutcome> {
  const plan = await readPlan(runtime);
  const pending = pendingSend(plan, []);
  const items: SendItem[] = [];
  for (const planned of pending.toCreate) {
    const built = buildIcuUpdate(planned);
    if (!built.ok) items.push({ kind: "problem", planned, problem: built.error.code });
    else if (built.value.kind === "unchanged") items.push({ kind: "aligned", planned });
    else items.push({ kind: "send", planned, update: built.value });
  }
  for (const planned of pending.toUpdate) {
    const answer = await client.event(credentials, planned.externalId ?? "", signal);
    if (!answer.ok) {
      if (answer.error.kind === "not-found") items.push({ kind: "problem", planned, problem: "gone" });
      else if (answer.error.kind === "aborted") return { ok: false, error: "aborted" };
      else if (answer.error.kind === "auth" || answer.error.kind === "rate-limited") return { ok: false, error: answer.error.kind };
      else items.push({ kind: "problem", planned, problem: "network" });
      continue;
    }
    const previous = eventOf(answer.value);
    if (previous === null) {
      items.push({ kind: "problem", planned, problem: "previous-unreadable" });
      continue;
    }
    const built = buildIcuUpdate(planned, previous);
    if (!built.ok) items.push({ kind: "problem", planned, problem: built.error.code });
    else if (built.value.kind === "unchanged") items.push({ kind: "aligned", planned });
    else items.push({ kind: "send", planned, update: built.value });
  }
  return { ok: true, view: { items, deletions: pending.toDelete.length } };
}

export type SendResult = Readonly<{ id: string; status: "sent" | "aligned" | "failed" | "not-recorded"; error?: IcuFetchErrorKind }>;

const Created = z.object({ id: z.union([z.string().trim().min(1).max(64), z.number().int().nonnegative()]).transform(String) });

async function record(runtime: AppRuntime, planned: PlannedWorkout, externalId: string): Promise<boolean> {
  const plan = await readPlan(runtime);
  const next = markSent(plan, new Map([[planned.id, { externalId }]])).find((w) => w.id === planned.id);
  if (next === undefined) return false;
  const written = await putRecords(runtime.data.ctx, [{ key: { collection: PLANNED, id: planned.id }, data: plannedWorkoutToData(next) }]);
  return written.ok;
}

/** Sends what `prepareSend` showed, one workout at a time; a failure of one does not stop or undo the others. */
export async function performSend(runtime: AppRuntime, client: IcuClient, credentials: IcuCredentials, view: SendPlanView, signal?: AbortSignal): Promise<readonly SendResult[]> {
  const results: SendResult[] = [];
  for (const item of view.items) {
    if (item.kind === "problem") continue;
    if (item.kind === "aligned") {
      const ok = await record(runtime, item.planned, item.planned.externalId ?? "");
      results.push({ id: item.planned.id, status: ok ? "aligned" : "not-recorded" });
      continue;
    }
    const send = item.update.kind === "create" ? ({ kind: "create", body: item.update.body } as const) : ({ kind: "update", eventId: item.update.eventId, body: item.update.body } as const);
    const answer = await client.sendEvent(credentials, send, signal);
    if (!answer.ok) {
      results.push({ id: item.planned.id, status: "failed", error: answer.error.kind });
      if (answer.error.kind === "auth" || answer.error.kind === "rate-limited" || answer.error.kind === "aborted") break;
      continue;
    }
    const externalId = item.update.kind === "update" ? item.update.eventId : (Created.safeParse(answer.value).data?.id ?? null);
    if (externalId === null) {
      results.push({ id: item.planned.id, status: "not-recorded" });
      continue;
    }
    results.push({ id: item.planned.id, status: (await record(runtime, item.planned, externalId)) ? "sent" : "not-recorded" });
  }
  return results;
}
