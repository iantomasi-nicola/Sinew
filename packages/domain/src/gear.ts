import { isIsoDate, type IsoDate } from "./calendar";
import type { Activity } from "./activities";
import { err, ok, type Result } from "./result";

/**
 * Gear (shoes, bikes, watches…) and how much it has been used. A use is an explicit link «this session used this gear»; nothing
 * is linked behind the person's back (`suggestUses` only PROPOSES, the screen writes after one tap). The replacement limit is a
 * number the person declares: the app invents no threshold and never says «replace now», it only shows how much of the declared
 * limit is used. Everything here is arithmetic over what was recorded; a missing distance is unknown, never zero.
 */
export type GearError =
  | "invalid-id"
  | "invalid-name"
  | "invalid-kind"
  | "invalid-sport"
  | "invalid-start-meters"
  | "invalid-start-seconds"
  | "invalid-day"
  | "invalid-limit"
  | "invalid-note"
  | "invalid-activity"
  | "retired-before-start";

export const GEAR_KINDS = ["shoes", "bike", "watch", "other"] as const;
export type GearKind = (typeof GEAR_KINDS)[number];

export const MAX_GEAR_NAME = 60;
export const MAX_GEAR_NOTE = 300;
export const MAX_GEAR_SPORTS = 8;

export type Gear = Readonly<{
  id: string;
  name: string;
  kind: GearKind;
  /** Sports this gear is the usual one for (lower-case, as the activities spell them); used only to propose links. */
  sports: readonly string[];
  /** Distance and time done with it before the app kept count (e.g. a pair of shoes bought months ago). */
  startMeters: number;
  startSeconds: number;
  since?: IsoDate;
  retiredOn?: IsoDate;
  /** The person's own replacement limit; absent = none declared. */
  limitMeters?: number;
  limitSeconds?: number;
  note?: string;
}>;

export type GearInput = Readonly<{
  id: string;
  name: string;
  kind: string;
  sports?: readonly string[];
  startMeters?: number;
  startSeconds?: number;
  since?: string;
  retiredOn?: string;
  limitMeters?: number;
  limitSeconds?: number;
  note?: string;
}>;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function createGear(input: GearInput): Result<Gear, GearError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name === "" || name.length > MAX_GEAR_NAME) return err("invalid-name");
  if (!(GEAR_KINDS as readonly string[]).includes(input.kind)) return err("invalid-kind");
  const sports = [...new Set((input.sports ?? []).map((s) => s.trim().toLowerCase()))];
  if (sports.length > MAX_GEAR_SPORTS || sports.some((s) => s === "" || s.length > 40)) return err("invalid-sport");
  const startMeters = input.startMeters ?? 0;
  const startSeconds = input.startSeconds ?? 0;
  if (!finite(startMeters) || startMeters < 0) return err("invalid-start-meters");
  if (!finite(startSeconds) || startSeconds < 0) return err("invalid-start-seconds");
  if (input.since !== undefined && !isIsoDate(input.since)) return err("invalid-day");
  if (input.retiredOn !== undefined && !isIsoDate(input.retiredOn)) return err("invalid-day");
  if (input.since !== undefined && input.retiredOn !== undefined && input.retiredOn < input.since) return err("retired-before-start");
  if (input.limitMeters !== undefined && (!finite(input.limitMeters) || input.limitMeters <= 0)) return err("invalid-limit");
  if (input.limitSeconds !== undefined && (!finite(input.limitSeconds) || input.limitSeconds <= 0)) return err("invalid-limit");
  const note = input.note?.trim();
  if (note !== undefined && note.length > MAX_GEAR_NOTE) return err("invalid-note");
  return ok(Object.freeze({
    id: input.id,
    name,
    kind: input.kind as GearKind,
    sports: Object.freeze(sports),
    startMeters,
    startSeconds,
    ...(input.since === undefined ? {} : { since: input.since as IsoDate }),
    ...(input.retiredOn === undefined ? {} : { retiredOn: input.retiredOn as IsoDate }),
    ...(input.limitMeters === undefined ? {} : { limitMeters: input.limitMeters }),
    ...(input.limitSeconds === undefined ? {} : { limitSeconds: input.limitSeconds }),
    ...(note === undefined || note === "" ? {} : { note }),
  }));
}

/** «This session used this gear». The id is derived from the pair, so linking twice is the same record. */
export type GearUse = Readonly<{ id: string; activityId: string; gearId: string }>;

export function createGearUse(input: GearUse): Result<GearUse, GearError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (typeof input.activityId !== "string" || input.activityId.trim() === "") return err("invalid-activity");
  if (typeof input.gearId !== "string" || input.gearId.trim() === "") return err("invalid-id");
  return ok(Object.freeze({ id: input.id, activityId: input.activityId, gearId: input.gearId }));
}

export type LimitProgress = Readonly<{ limit: number; used: number; remaining: number; ratio: number; reached: boolean }>;

export type GearUsage = Readonly<{
  gear: Gear;
  meters: number;
  seconds: number;
  sessions: number;
  /** Linked sessions with no recorded distance: their kilometres are unknown, not zero. */
  withoutDistance: number;
  lastDay?: IsoDate;
  distanceLimit?: LimitProgress;
  timeLimit?: LimitProgress;
}>;

function progress(limit: number | undefined, used: number): LimitProgress | undefined {
  if (limit === undefined) return undefined;
  return { limit, used, remaining: limit > used ? limit - used : 0, ratio: used / limit, reached: used >= limit };
}

/** Total use of one gear: what was done before (`start*`) plus every linked session found among `activities`. */
export function gearUsage(gear: Gear, uses: readonly GearUse[], activities: readonly Activity[]): GearUsage {
  const linked = new Set(uses.filter((u) => u.gearId === gear.id).map((u) => u.activityId));
  let meters = gear.startMeters;
  let seconds = gear.startSeconds;
  let sessions = 0;
  let withoutDistance = 0;
  let lastDay: IsoDate | undefined;
  for (const a of activities) {
    if (!linked.has(a.id)) continue;
    sessions += 1;
    seconds += a.durationSeconds;
    if (a.distanceMeters === undefined) withoutDistance += 1;
    else meters += a.distanceMeters;
    if (lastDay === undefined || a.day > lastDay) lastDay = a.day;
  }
  const distanceLimit = progress(gear.limitMeters, meters);
  const timeLimit = progress(gear.limitSeconds, seconds);
  return { gear, meters, seconds, sessions, withoutDistance, ...(lastDay === undefined ? {} : { lastDay }), ...(distanceLimit === undefined ? {} : { distanceLimit }), ...(timeLimit === undefined ? {} : { timeLimit }) };
}

export type ProposedUse = Readonly<{ activity: Activity; gear: Gear }>;

/**
 * Sessions with no gear of a kind, for which exactly ONE active gear of that kind is the usual one for the sport. Several candidates of
 * the same kind = ambiguous = no proposal. Gear is active on a day inside [since, retiredOn]. Nothing is written by this function.
 */
export function suggestUses(gear: readonly Gear[], uses: readonly GearUse[], activities: readonly Activity[]): readonly ProposedUse[] {
  const kindOf = new Map(gear.map((g) => [g.id, g.kind]));
  const linkedKinds = new Map<string, Set<GearKind>>();
  for (const u of uses) {
    const kind = kindOf.get(u.gearId);
    if (kind === undefined) continue;
    const set = linkedKinds.get(u.activityId) ?? new Set<GearKind>();
    set.add(kind);
    linkedKinds.set(u.activityId, set);
  }
  const out: ProposedUse[] = [];
  for (const activity of activities) {
    const sport = activity.sport.trim().toLowerCase();
    const byKind = new Map<GearKind, Gear[]>();
    for (const g of gear) {
      if (!g.sports.includes(sport)) continue;
      if (g.since !== undefined && activity.day < g.since) continue;
      if (g.retiredOn !== undefined && activity.day > g.retiredOn) continue;
      byKind.set(g.kind, [...(byKind.get(g.kind) ?? []), g]);
    }
    for (const [kind, candidates] of byKind) {
      const only = candidates[0];
      if (candidates.length !== 1 || only === undefined || linkedKinds.get(activity.id)?.has(kind) === true) continue;
      out.push({ activity, gear: only });
    }
  }
  return out;
}
