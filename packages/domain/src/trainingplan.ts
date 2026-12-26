import { addDays, isIsoDate, isMonday, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * The training plan: what is INTENDED to be done, per day. The `script` is an opaque string here
 * (another module interprets it). Nothing in this file touches the network or the clock: sending to
 * intervals.icu is only ever an action PLAN (`pendingSend`) that the user confirms explicitly.
 */
export type WorkoutSource = "local" | "intervals";

export type SyncState = "in-sync" | "needs-send" | "needs-delete-remote" | "local-only";

export type PlannedWorkout = Readonly<{
  id: string;
  day: IsoDate;
  /** `HH:MM` (24h), when the user fixed a time. */
  startTime?: string;
  title: string;
  sport: string;
  script: string;
  /** Declared by the user or the parser; unknown is `undefined`, never 0. */
  durationSeconds?: number;
  /** A locked workout cannot be moved, changed, swapped or removed. */
  locked?: boolean;
  source: WorkoutSource;
  /** Id on intervals.icu, when it exists there. */
  externalId?: string;
  sync: SyncState;
}>;

export type PlannedWorkoutInput = Readonly<{
  id: string;
  day: IsoDate;
  startTime?: string;
  title: string;
  sport: string;
  script: string;
  durationSeconds?: number;
  locked?: boolean;
  source: WorkoutSource;
  externalId?: string;
  sync: SyncState;
}>;

export type TrainingPlanError =
  | "invalid-id"
  | "invalid-day"
  | "invalid-time"
  | "invalid-title"
  | "invalid-sport"
  | "invalid-script"
  | "invalid-duration"
  | "invalid-external-id"
  | "invalid-source"
  | "invalid-sync"
  | "duplicate-id"
  | "duplicate-external-id"
  | "unknown-workout"
  | "locked"
  | "same-day"
  | "not-monday";

/** A deletion on intervals.icu that the user has not yet confirmed: returned apart, never lost. */
export type PendingDeletion = Readonly<{ externalId: string; day: IsoDate }>;

export type WorkoutPatch = Readonly<{
  title?: string;
  script?: string;
  sport?: string;
  /** `null` clears it; absent keeps it. */
  startTime?: string | null;
  /** `null` clears it; absent keeps it. */
  durationSeconds?: number | null;
}>;

export type SendPlan = Readonly<{
  toCreate: readonly PlannedWorkout[];
  toUpdate: readonly PlannedWorkout[];
  toDelete: readonly PendingDeletion[];
}>;

export type RemoteWorkout = Readonly<{
  externalId: string;
  day: IsoDate;
  startTime?: string;
  title: string;
  sport: string;
  script: string;
  durationSeconds?: number;
}>;

export type MergeConflict = Readonly<{ id: string; local: PlannedWorkout; remote: RemoteWorkout }>;

export type MergeResult = Readonly<{
  plan: readonly PlannedWorkout[];
  conflicts: readonly MergeConflict[];
  /** Ids of local workouts that have an externalId no longer present remotely: kept locally, to be decided. */
  missingRemote: readonly string[];
}>;

export type DayLoad = Readonly<{
  day: IsoDate;
  count: number;
  /** Sum of the known durations. */
  knownSeconds: number;
  /** False when at least one workout of the day has no duration. */
  durationKnown: boolean;
}>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SOURCES: readonly string[] = ["local", "intervals"];
const SYNCS: readonly string[] = ["in-sync", "needs-send", "needs-delete-remote", "local-only"];

function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

function validTime(value: unknown): boolean {
  return typeof value === "string" && TIME.test(value);
}

function validDuration(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

type Optionals = Readonly<{
  startTime: string | undefined;
  durationSeconds: number | undefined;
  locked: boolean | undefined;
  externalId: string | undefined;
}>;

type Core = Readonly<{
  id: string;
  day: IsoDate;
  title: string;
  sport: string;
  script: string;
  source: WorkoutSource;
  sync: SyncState;
}>;

/** Builds a workout carrying only the optional fields that are defined (exactOptionalPropertyTypes). */
function assemble(core: Core, opt: Optionals): PlannedWorkout {
  return Object.freeze({
    ...core,
    ...(opt.startTime !== undefined ? { startTime: opt.startTime } : {}),
    ...(opt.durationSeconds !== undefined ? { durationSeconds: opt.durationSeconds } : {}),
    ...(opt.locked !== undefined ? { locked: opt.locked } : {}),
    ...(opt.externalId !== undefined ? { externalId: opt.externalId } : {}),
  });
}

function coreOf(w: PlannedWorkout): Core {
  return { id: w.id, day: w.day, title: w.title, sport: w.sport, script: w.script, source: w.source, sync: w.sync };
}

function optionalsOf(w: PlannedWorkout): Optionals {
  return { startTime: w.startTime, durationSeconds: w.durationSeconds, locked: w.locked, externalId: w.externalId };
}

function validate(input: PlannedWorkoutInput): TrainingPlanError | null {
  if (blank(input.id)) return "invalid-id";
  if (!isIsoDate(input.day)) return "invalid-day";
  if (blank(input.title)) return "invalid-title";
  if (blank(input.sport)) return "invalid-sport";
  if (typeof input.script !== "string") return "invalid-script";
  if (input.startTime !== undefined && !validTime(input.startTime)) return "invalid-time";
  if (input.durationSeconds !== undefined && !validDuration(input.durationSeconds)) return "invalid-duration";
  if (input.externalId !== undefined && blank(input.externalId)) return "invalid-external-id";
  if (!SOURCES.includes(input.source)) return "invalid-source";
  if (!SYNCS.includes(input.sync)) return "invalid-sync";
  return null;
}

/** Validates a workout; when the current plan is given, the id must also be new in it. */
export function createPlannedWorkout(
  input: PlannedWorkoutInput,
  plan: readonly PlannedWorkout[] = [],
): Result<PlannedWorkout, TrainingPlanError> {
  const problem = validate(input);
  if (problem !== null) return err(problem);
  if (plan.some((w) => w.id === input.id)) return err("duplicate-id");
  if (input.externalId !== undefined && plan.some((w) => w.externalId === input.externalId)) {
    return err("duplicate-external-id");
  }
  return ok(
    assemble(
      { id: input.id, day: input.day, title: input.title, sport: input.sport, script: input.script, source: input.source, sync: input.sync },
      { startTime: input.startTime, durationSeconds: input.durationSeconds, locked: input.locked, externalId: input.externalId },
    ),
  );
}

/** A local edit: what is already on intervals.icu now differs and must be re-sent, only on request. */
function afterLocalEdit(sync: SyncState): SyncState {
  return sync === "in-sync" ? "needs-send" : sync;
}

function indexOf(plan: readonly PlannedWorkout[], id: string): number {
  return plan.findIndex((w) => w.id === id);
}

function replaceAt(plan: readonly PlannedWorkout[], index: number, next: PlannedWorkout): readonly PlannedWorkout[] {
  return Object.freeze(plan.map((w, i) => (i === index ? next : w)));
}

export function moveWorkout(
  plan: readonly PlannedWorkout[],
  id: string,
  toDay: IsoDate,
  toTime?: string,
): Result<readonly PlannedWorkout[], TrainingPlanError> {
  if (!isIsoDate(toDay)) return err("invalid-day");
  if (toTime !== undefined && !validTime(toTime)) return err("invalid-time");
  const index = indexOf(plan, id);
  const w = plan[index];
  if (w === undefined) return err("unknown-workout");
  if (w.locked === true) return err("locked");
  const time = toTime ?? w.startTime;
  if (w.day === toDay && time === w.startTime) return ok(plan);
  return ok(replaceAt(plan, index, assemble({ ...coreOf(w), day: toDay, sync: afterLocalEdit(w.sync) }, { ...optionalsOf(w), startTime: time })));
}

/** Locks or unlocks a workout. The lock belongs to this device's plan: the sync state does not change. */
export function setLocked(plan: readonly PlannedWorkout[], id: string, locked: boolean): Result<readonly PlannedWorkout[], TrainingPlanError> {
  const index = indexOf(plan, id);
  const w = plan[index];
  if (w === undefined) return err("unknown-workout");
  if ((w.locked === true) === locked) return ok(plan);
  return ok(replaceAt(plan, index, assemble(coreOf(w), { ...optionalsOf(w), locked: locked ? true : undefined })));
}

/** The copy is ALWAYS local-only, unlocked and without externalId: it never touches intervals.icu on its own. */
export function copyWorkout(
  plan: readonly PlannedWorkout[],
  id: string,
  toDay: IsoDate,
  newId: string,
): Result<readonly PlannedWorkout[], TrainingPlanError> {
  if (!isIsoDate(toDay)) return err("invalid-day");
  if (blank(newId)) return err("invalid-id");
  const w = plan[indexOf(plan, id)];
  if (w === undefined) return err("unknown-workout");
  if (plan.some((x) => x.id === newId)) return err("duplicate-id");
  const copy = assemble(
    { ...coreOf(w), id: newId, day: toDay, source: "local", sync: "local-only" },
    { startTime: w.startTime, durationSeconds: w.durationSeconds, locked: undefined, externalId: undefined },
  );
  return ok(Object.freeze([...plan, copy]));
}

export function changeWorkout(
  plan: readonly PlannedWorkout[],
  id: string,
  patch: WorkoutPatch,
): Result<readonly PlannedWorkout[], TrainingPlanError> {
  if (patch.title !== undefined && blank(patch.title)) return err("invalid-title");
  if (patch.sport !== undefined && blank(patch.sport)) return err("invalid-sport");
  if (patch.script !== undefined && typeof patch.script !== "string") return err("invalid-script");
  if (patch.startTime !== undefined && patch.startTime !== null && !validTime(patch.startTime)) return err("invalid-time");
  if (patch.durationSeconds !== undefined && patch.durationSeconds !== null && !validDuration(patch.durationSeconds)) return err("invalid-duration");
  const index = indexOf(plan, id);
  const w = plan[index];
  if (w === undefined) return err("unknown-workout");
  if (w.locked === true) return err("locked");
  const core: Core = {
    ...coreOf(w),
    title: patch.title ?? w.title,
    sport: patch.sport ?? w.sport,
    script: patch.script ?? w.script,
  };
  const opt: Optionals = {
    ...optionalsOf(w),
    startTime: patch.startTime === null ? undefined : (patch.startTime ?? w.startTime),
    durationSeconds: patch.durationSeconds === null ? undefined : (patch.durationSeconds ?? w.durationSeconds),
  };
  const unchanged =
    core.title === w.title &&
    core.sport === w.sport &&
    core.script === w.script &&
    opt.startTime === w.startTime &&
    opt.durationSeconds === w.durationSeconds;
  if (unchanged) return ok(plan);
  return ok(replaceAt(plan, index, assemble({ ...core, sync: afterLocalEdit(w.sync) }, opt)));
}

/** Swaps the days of all the workouts of the two days; any locked workout on either day refuses the swap. */
export function swapDays(plan: readonly PlannedWorkout[], dayA: IsoDate, dayB: IsoDate): Result<readonly PlannedWorkout[], TrainingPlanError> {
  if (!isIsoDate(dayA) || !isIsoDate(dayB)) return err("invalid-day");
  if (dayA === dayB) return err("same-day");
  const involved = plan.filter((w) => w.day === dayA || w.day === dayB);
  if (involved.some((w) => w.locked === true)) return err("locked");
  return ok(
    Object.freeze(
      plan.map((w) => {
        if (w.day !== dayA && w.day !== dayB) return w;
        return assemble({ ...coreOf(w), day: w.day === dayA ? dayB : dayA, sync: afterLocalEdit(w.sync) }, optionalsOf(w));
      }),
    ),
  );
}

/**
 * Removes a workout. When it exists on intervals.icu (in-sync or needs-send) the deletion is NOT performed
 * remotely: it is returned as a `PendingDeletion` for the user to send explicitly.
 */
export function removeWorkout(
  plan: readonly PlannedWorkout[],
  id: string,
): Result<Readonly<{ plan: readonly PlannedWorkout[]; pendingDeletion: PendingDeletion | null }>, TrainingPlanError> {
  const index = indexOf(plan, id);
  const w = plan[index];
  if (w === undefined) return err("unknown-workout");
  if (w.locked === true) return err("locked");
  const remote = w.externalId !== undefined && (w.sync === "in-sync" || w.sync === "needs-send");
  const pendingDeletion: PendingDeletion | null =
    remote && w.externalId !== undefined ? Object.freeze({ externalId: w.externalId, day: w.day }) : null;
  return ok(Object.freeze({ plan: Object.freeze(plan.filter((_, i) => i !== index)), pendingDeletion }));
}


function byTime(a: PlannedWorkout, b: PlannedWorkout): number {
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  // Timed workouts first, untimed last, then by id for a stable order.
  const ta = a.startTime ?? "99:99";
  const tb = b.startTime ?? "99:99";
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The workouts of the week starting on `monday`, ordered by day and time. */
export function weekOf(plan: readonly PlannedWorkout[], monday: IsoDate): Result<readonly PlannedWorkout[], TrainingPlanError> {
  if (!isIsoDate(monday)) return err("invalid-day");
  if (!isMonday(monday)) return err("not-monday");
  const end = addDays(monday, 6);
  return ok(Object.freeze(plan.filter((w) => w.day >= monday && w.day <= end).sort(byTime)));
}

/** Seven entries, Monday to Sunday: count and known duration per day. */
export function loadByDay(plan: readonly PlannedWorkout[], monday: IsoDate): Result<readonly DayLoad[], TrainingPlanError> {
  if (!isIsoDate(monday)) return err("invalid-day");
  if (!isMonday(monday)) return err("not-monday");
  const loads: DayLoad[] = [];
  for (let i = 0; i < 7; i += 1) {
    const day = addDays(monday, i);
    const ofDay = plan.filter((w) => w.day === day);
    let knownSeconds = 0;
    let durationKnown = true;
    for (const w of ofDay) {
      if (w.durationSeconds === undefined) durationKnown = false;
      else knownSeconds += w.durationSeconds;
    }
    loads.push(Object.freeze({ day, count: ofDay.length, knownSeconds, durationKnown }));
  }
  return ok(Object.freeze(loads));
}

/** The user's explicit choice to put a local-only workout in the send queue. */
export function queueForSend(plan: readonly PlannedWorkout[], id: string): Result<readonly PlannedWorkout[], TrainingPlanError> {
  const index = indexOf(plan, id);
  const w = plan[index];
  if (w === undefined) return err("unknown-workout");
  if (w.sync !== "local-only") return ok(plan);
  return ok(replaceAt(plan, index, assemble({ ...coreOf(w), sync: "needs-send" }, optionalsOf(w))));
}

/** Pure action plan for "Send to intervals.icu": no network, no clock. Never includes local-only or in-sync. */
export function pendingSend(plan: readonly PlannedWorkout[], pendingDeletions: readonly PendingDeletion[]): SendPlan {
  const toCreate = plan.filter((w) => w.sync === "needs-send" && w.externalId === undefined);
  const toUpdate = plan.filter((w) => w.sync === "needs-send" && w.externalId !== undefined);
  const seen = new Set<string>();
  const toDelete: PendingDeletion[] = [];
  const candidates: PendingDeletion[] = [
    ...pendingDeletions,
    ...plan.flatMap((w) => (w.sync === "needs-delete-remote" && w.externalId !== undefined ? [{ externalId: w.externalId, day: w.day }] : [])),
  ];
  for (const d of candidates) {
    if (seen.has(d.externalId)) continue;
    seen.add(d.externalId);
    toDelete.push(d);
  }
  return Object.freeze({ toCreate: Object.freeze(toCreate), toUpdate: Object.freeze(toUpdate), toDelete: Object.freeze(toDelete) });
}

/** Moves to in-sync ONLY the needs-send workouts the remote confirmed; the rest stays needs-send. */
export function markSent(
  plan: readonly PlannedWorkout[],
  results: ReadonlyMap<string, Readonly<{ externalId: string }>>,
): readonly PlannedWorkout[] {
  return Object.freeze(
    plan.map((w) => {
      const confirmed = results.get(w.id);
      if (w.sync !== "needs-send" || confirmed === undefined || blank(confirmed.externalId)) return w;
      return assemble({ ...coreOf(w), sync: "in-sync" }, { ...optionalsOf(w), externalId: confirmed.externalId });
    }),
  );
}

/** Keeps the pending deletions the remote did NOT confirm (by externalId). */
export function markDeleted(pendingDeletions: readonly PendingDeletion[], deletedExternalIds: ReadonlySet<string>): readonly PendingDeletion[] {
  return Object.freeze(pendingDeletions.filter((d) => !deletedExternalIds.has(d.externalId)));
}

function validateRemote(r: RemoteWorkout): TrainingPlanError | null {
  if (blank(r.externalId)) return "invalid-external-id";
  if (!isIsoDate(r.day)) return "invalid-day";
  if (blank(r.title)) return "invalid-title";
  if (blank(r.sport)) return "invalid-sport";
  if (typeof r.script !== "string") return "invalid-script";
  if (r.startTime !== undefined && !validTime(r.startTime)) return "invalid-time";
  if (r.durationSeconds !== undefined && !validDuration(r.durationSeconds)) return "invalid-duration";
  return null;
}

function sameContent(w: PlannedWorkout, r: RemoteWorkout): boolean {
  return (
    w.day === r.day &&
    w.startTime === r.startTime &&
    w.title === r.title &&
    w.sport === r.sport &&
    w.script === r.script &&
    w.durationSeconds === r.durationSeconds
  );
}

/**
 * Imports the remote state without ever losing local work:
 * new remote -> added in-sync; matching in-sync local -> fields updated; matching needs-send local -> NOT
 * overwritten, reported in `conflicts`; local-only / needs-delete-remote -> untouched; a local with an
 * externalId absent from the remote -> kept and reported in `missingRemote` (only within `window`, when given,
 * because the remote read normally covers a date range).
 */
export function mergeRemote(
  plan: readonly PlannedWorkout[],
  remote: readonly RemoteWorkout[],
  window?: Readonly<{ from: IsoDate; to: IsoDate }>,
): Result<MergeResult, TrainingPlanError> {
  const remoteIds = new Set<string>();
  for (const r of remote) {
    const problem = validateRemote(r);
    if (problem !== null) return err(problem);
    if (remoteIds.has(r.externalId)) return err("duplicate-external-id");
    remoteIds.add(r.externalId);
  }
  const byExternal = new Map<string, PlannedWorkout>();
  for (const w of plan) if (w.externalId !== undefined) byExternal.set(w.externalId, w);
  const usedIds = new Set(plan.map((w) => w.id));

  const conflicts: MergeConflict[] = [];
  const replacements = new Map<string, PlannedWorkout>();
  const additions: PlannedWorkout[] = [];
  for (const r of remote) {
    const local = byExternal.get(r.externalId);
    if (local === undefined) {
      const id = `intervals:${r.externalId}`;
      if (usedIds.has(id)) return err("duplicate-id");
      usedIds.add(id);
      additions.push(
        assemble(
          { id, day: r.day, title: r.title, sport: r.sport, script: r.script, source: "intervals", sync: "in-sync" },
          { startTime: r.startTime, durationSeconds: r.durationSeconds, locked: undefined, externalId: r.externalId },
        ),
      );
    } else if (local.sync === "in-sync") {
      replacements.set(
        local.id,
        assemble(
          { ...coreOf(local), day: r.day, title: r.title, sport: r.sport, script: r.script },
          { ...optionalsOf(local), startTime: r.startTime, durationSeconds: r.durationSeconds },
        ),
      );
    } else if (local.sync === "needs-send" && !sameContent(local, r)) {
      conflicts.push(Object.freeze({ id: local.id, local, remote: r }));
    }
  }

  const inWindow = (day: IsoDate): boolean => window === undefined || (day >= window.from && day <= window.to);
  const missingRemote = plan
    .filter((w) => w.externalId !== undefined && !remoteIds.has(w.externalId) && w.sync !== "local-only" && inWindow(w.day))
    .map((w) => w.id);

  return ok(
    Object.freeze({
      plan: Object.freeze([...plan.map((w) => replacements.get(w.id) ?? w), ...additions]),
      conflicts: Object.freeze(conflicts),
      missingRemote: Object.freeze(missingRemote),
    }),
  );
}
