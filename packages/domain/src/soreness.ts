import { addDays, isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * Muscle soreness (DOMS) by muscle group, as the person feels it. One record per day: the record's presence means «I answered
 * that day» and an EMPTY list of groups means «no soreness», which is a recorded answer. A day without a record is «not recorded»
 * (null is not 0). The scale is three plain steps, a description and not a measurement; nothing here scores or interprets it
 * and nothing is derived from it except counts of what the person wrote.
 */
export type SorenessError = "invalid-id" | "invalid-day" | "invalid-group" | "invalid-level" | "invalid-overall";

/** The overall 0..10 reading the Check-in used to hold (`daily_wellness.doms`); see {@link planDomsMove}. */
export const OVERALL_SORENESS_MAX = 10;

export const SORENESS_GROUPS = ["quadriceps", "hamstrings", "glutes", "calves", "chest", "back", "shoulders", "arms", "core"] as const;
export type SorenessGroup = (typeof SORENESS_GROUPS)[number];

/** 1 = light (noticed only when moving), 2 = moderate (limits some movements), 3 = strong (hard to move normally). */
export const SORENESS_LEVELS = [1, 2, 3] as const;
export type SorenessLevel = (typeof SORENESS_LEVELS)[number];

export type SorenessDay = Readonly<{
  id: string;
  day: IsoDate;
  /** Only the sore groups; every group left out is not sore. */
  groups: Readonly<Partial<Record<SorenessGroup, SorenessLevel>>>;
  /**
   * `false`: the day carries ONLY an overall reading moved here from the old Check-in field (`overall`); which groups were sore is not known,
   * so an empty `groups` does not mean «not sore» and the day does not count as answered for any group.
   */
  groupsKnown: boolean;
  /** The old overall 0..10 reading, kept exactly as typed (never converted to levels, never summed with groups). */
  overall?: number;
}>;

export type SorenessDayInput = Readonly<{ id: string; day: IsoDate; groups?: Readonly<Record<string, number>>; groupsKnown?: boolean; overall?: number }>;

export const isSorenessGroup = (value: unknown): value is SorenessGroup => (SORENESS_GROUPS as readonly unknown[]).includes(value);
export const isSorenessLevel = (value: unknown): value is SorenessLevel => (SORENESS_LEVELS as readonly unknown[]).includes(value);

export function createSorenessDay(input: SorenessDayInput): Result<SorenessDay, SorenessError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (!isIsoDate(input.day)) return err("invalid-day");
  const groups: { [G in SorenessGroup]?: SorenessLevel } = {};
  for (const [group, level] of Object.entries(input.groups ?? {})) {
    if (!isSorenessGroup(group)) return err("invalid-group");
    if (!isSorenessLevel(level)) return err("invalid-level");
    groups[group] = level;
  }
  const groupsKnown = input.groupsKnown ?? true;
  if (!groupsKnown && Object.keys(groups).length > 0) return err("invalid-group");
  if (input.overall !== undefined && !(Number.isInteger(input.overall) && input.overall >= 0 && input.overall <= OVERALL_SORENESS_MAX)) return err("invalid-overall");
  // A day with no groups described and no overall reading would say nothing at all.
  if (!groupsKnown && input.overall === undefined) return err("invalid-overall");
  return ok(Object.freeze({ id: input.id, day: input.day, groups: Object.freeze(groups), groupsKnown, ...(input.overall === undefined ? {} : { overall: input.overall }) }));
}

/** Groups of a day in the fixed screen order. */
export function soreGroups(day: SorenessDay): readonly Readonly<{ group: SorenessGroup; level: SorenessLevel }>[] {
  return SORENESS_GROUPS.flatMap((group) => {
    const level = day.groups[group];
    return level === undefined ? [] : [{ group, level }];
  });
}

export type SorenessCell = Readonly<{ day: IsoDate; recorded: boolean; level: SorenessLevel | null }>;

/** One cell per day for a group from `from` to `to`: not recorded (`recorded: false`), recorded and not sore (`level: null`), or the level. Last record of a day wins. */
export function sorenessHistory(days: readonly SorenessDay[], group: SorenessGroup, from: IsoDate, to: IsoDate): readonly SorenessCell[] {
  const byDay = new Map<IsoDate, SorenessDay>();
  for (const d of days) if (d.groupsKnown) byDay.set(d.day, d);
  const out: SorenessCell[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const rec = byDay.get(day);
    out.push(rec === undefined ? { day, recorded: false, level: null } : { day, recorded: true, level: rec.groups[group] ?? null });
  }
  return out;
}

/** For each group: on how many of the recorded days of the window it was sore. `recordedDays` is the denominator to show, never the window length. */
export function sorenessSummary(days: readonly SorenessDay[], to: IsoDate, windowDays: number): Readonly<{ recordedDays: number; windowDays: number; soreDays: Readonly<Record<SorenessGroup, number>> }> {
  const from = addDays(to, -(windowDays - 1));
  const latest = new Map<IsoDate, SorenessDay>();
  for (const d of days) if (d.groupsKnown && d.day >= from && d.day <= to) latest.set(d.day, d);
  const soreDays = Object.fromEntries(SORENESS_GROUPS.map((g) => [g, 0])) as Record<SorenessGroup, number>;
  for (const d of latest.values()) for (const g of SORENESS_GROUPS) if (d.groups[g] !== undefined) soreDays[g] += 1;
  return { recordedDays: latest.size, windowDays, soreDays };
}

/** A day whose soreness is only an old overall reading is still a day with a record, but not an answer by group. */
export const hasGroupAnswer = (day: SorenessDay | undefined): day is SorenessDay => day !== undefined && day.groupsKnown;
