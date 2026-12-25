import { addDays, EFFORT_MAX, EFFORT_MIN, mondayOf, type IsoDate } from "@sinew/domain";
import { invalid, ok, quantity, type Method, type Quantity, type Result } from "./result";
import { Checker } from "./validate";

/*
  Internal load of training from the effort the person declares (session RPE). Registry: docs/SCIENTIFIC_METHODS.md, SCI-TR-07, active since
  2026-12-25. It only DESCRIBES: no threshold, no ratio between weeks (the acute:chronic ratio is contested and rejected there), no warning.
*/

const LOAD: Method = { id: "SCI-TR-07", version: 1 };
const DISABLED = [{ field: "enabled", code: "method_disabled", message: "SCI-TR-07 is switched off" }] as const;

/** How many weeks the current one is shown next to. A choice of presentation, not a physiological window. */
export const LOAD_PREVIOUS_WEEKS = 4;
/** Plausibility limit of ours: a longer recording has no load rather than a huge one. */
const MAX_MINUTES = 24 * 60;

/** SCI-TR-07: load (arbitrary units) = RPE of the whole session × its minutes. `enabled` is the registry switch: the caller owns it. */
export function sessionLoad(input: { readonly rpe: number; readonly minutes: number }, options: { readonly enabled: boolean }): Result<Quantity<"AU">> {
  if (options.enabled !== true) return invalid(DISABLED);
  const c = new Checker();
  c.integer("rpe", input.rpe, EFFORT_MIN, EFFORT_MAX);
  c.positive("minutes", input.minutes, MAX_MINUTES, "min");
  if (c.issues.length > 0) return invalid(c.issues);
  return ok(quantity(input.rpe * input.minutes, "AU", "estimated", LOAD));
}

export interface LoadSession {
  readonly day: IsoDate;
  readonly minutes: number;
  /** `null` when the person did not say it: the session has no load, which is not a load of zero. */
  readonly rpe: number | null;
}

export interface WeekLoad {
  readonly monday: IsoDate;
  /** The sum over the sessions that have a load; `null` when none has one. */
  readonly load: Quantity<"AU"> | null;
  /** Sessions in the sum. */
  readonly counted: number;
  /** Sessions of the week without a load: when there are any, the sum is only a part of the week. */
  readonly missing: number;
}

export interface WeeklyLoad {
  readonly week: WeekLoad;
  /** The weeks before, oldest first. */
  readonly previous: readonly WeekLoad[];
  /** The mean of the COMPLETE weeks before (at least one session, none without a load) and how many they are; `null` with none. */
  readonly previousMean: { readonly load: Quantity<"AU">; readonly weeks: number } | null;
}

/** SCI-TR-07: the load of the week (Monday to Sunday) that holds `day`, and of the four before it. */
export function weeklyLoad(sessions: readonly LoadSession[], day: IsoDate, options: { readonly enabled: boolean }): Result<WeeklyLoad> {
  if (options.enabled !== true) return invalid(DISABLED);
  const monday = mondayOf(day);
  const weekOf = (start: IsoDate): WeekLoad => {
    const end = addDays(start, 6);
    let sum = 0;
    let counted = 0;
    let missing = 0;
    for (const s of sessions) {
      if (s.day < start || s.day > end) continue;
      const load = s.rpe === null ? null : sessionLoad({ rpe: s.rpe, minutes: s.minutes }, options);
      if (load?.status === "ok") {
        sum += load.value.value;
        counted += 1;
      } else missing += 1;
    }
    return { monday: start, load: counted === 0 ? null : quantity(sum, "AU", "estimated", LOAD), counted, missing };
  };
  const previous = Array.from({ length: LOAD_PREVIOUS_WEEKS }, (_, i) => weekOf(addDays(monday, -7 * (LOAD_PREVIOUS_WEEKS - i))));
  const complete = previous.flatMap((w) => (w.load !== null && w.missing === 0 ? [w.load.value] : []));
  const previousMean = complete.length === 0 ? null : { load: quantity(complete.reduce((a, b) => a + b, 0) / complete.length, "AU", "estimated", LOAD), weeks: complete.length };
  return ok({ week: weekOf(monday), previous, previousMean });
}
