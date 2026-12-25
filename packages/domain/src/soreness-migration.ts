import type { IsoDate } from "./calendar";
import type { SorenessDay } from "./soreness";
import type { DailyWellness } from "./wellness";

/**
 * The move of the old overall soreness (`daily_wellness.doms`, 0..10, typed in the Check-in) to the soreness-by-group records, declared (SNW-2806).
 *
 * Why: two ways to say «I am sore» lived side by side. The Check-in no longer asks for the overall number; the soreness screen is the one place.
 * The old numbers are NOT converted into levels or groups (that would invent data): each one is kept exactly as typed as `overall` on the soreness
 * record of its day, which then says «groups not described» (`groupsKnown: false`) unless the person had already answered by group that day.
 *
 * Both directions are plans, pure functions of what is stored: the caller writes the destination BEFORE it removes the source, so a crash in
 * between leaves a copy in both places and never none, and running the plan again finishes the job (idempotent). Where the two places already
 * hold DIFFERENT values for a day nothing is touched and the day is reported as a conflict.
 */
export type DomsMove = Readonly<{
  day: IsoDate;
  value: number;
  wellnessId: string;
  /** The soreness record of the day if there is one (its groups stay as they are). */
  sorenessId: string | null;
  /** `false` when the soreness record already holds this very value (an earlier run was interrupted): only the source is left to remove. */
  writeOverall: boolean;
}>;

export type DomsPlan<M> = Readonly<{ moves: readonly M[]; conflicts: readonly IsoDate[] }>;

const lastPerDay = <T extends { readonly day: IsoDate }>(rows: readonly T[]): Map<IsoDate, T> => {
  const out = new Map<IsoDate, T>();
  for (const row of rows) out.set(row.day, row);
  return out;
};

/** Forward: every day with an old overall reading and no different overall on the soreness side. Ordered by day. */
export function planDomsMove(wellness: readonly DailyWellness[], soreness: readonly SorenessDay[]): DomsPlan<DomsMove> {
  const sore = lastPerDay(soreness);
  const moves: DomsMove[] = [];
  const conflicts: IsoDate[] = [];
  for (const w of [...lastPerDay(wellness).values()].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (w.doms === undefined) continue;
    const s = sore.get(w.day);
    if (s?.overall !== undefined && s.overall !== w.doms.value) conflicts.push(w.day);
    else moves.push({ day: w.day, value: w.doms.value, wellnessId: w.id, sorenessId: s?.id ?? null, writeOverall: s?.overall === undefined });
  }
  return { moves, conflicts };
}

export type DomsRestore = Readonly<{
  day: IsoDate;
  value: number;
  sorenessId: string;
  /** The day's wellness record, `null` when there is none and one has to be made. */
  wellnessId: string | null;
  /** `false` when the wellness record already holds this value: only the soreness side is left to clean. */
  writeDoms: boolean;
  /** The soreness record held nothing but the overall reading: it goes away entirely (otherwise only `overall` is removed from it). */
  removeRecord: boolean;
}>;

/** Backward: every soreness record with an overall reading goes back to the Check-in's field, unless that field holds something different. */
export function planDomsRestore(wellness: readonly DailyWellness[], soreness: readonly SorenessDay[]): DomsPlan<DomsRestore> {
  const well = lastPerDay(wellness);
  const restores: DomsRestore[] = [];
  const conflicts: IsoDate[] = [];
  for (const s of [...lastPerDay(soreness).values()].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (s.overall === undefined) continue;
    const w = well.get(s.day);
    if (w?.doms !== undefined && w.doms.value !== s.overall) conflicts.push(s.day);
    else restores.push({ day: s.day, value: s.overall, sorenessId: s.id, wellnessId: w?.id ?? null, writeDoms: w?.doms === undefined, removeRecord: !s.groupsKnown });
  }
  return { moves: restores, conflicts };
}
