import { createDailyWellness, isWellnessValue, type DailyWellnessInput, type IsoDate, type WellnessField, type WellnessReadingInput } from "@sinew/domain";
import { field, isObj, numberOf, type Obj } from "./legacy-read";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { dailyWellnessToData } from "./wellness-records";

/**
 * The daily readings of the old log (`logm[month].days[day]`): resting heart rate `rhr` (bpm), `hrv` (ms), measured
 * `sleep` (HOURS), `water` (ml) and the journal `jr = { p, m, e, s, f, n, d, t }`. The old Engine shows a number only
 * when it is above 0 (and a journal value only when it is a whole number 1..5): the same rule decides here what counts
 * as recorded. Everything is taken as typed by the user (the old log does not say where a number came from), so a later
 * read of intervals.icu can never overwrite it. The sleep ESTIMATE (`settings.sleep`) is not read here: it is discarded
 * by decision. Soreness by body area (`jr.d`) and the training feel (`jr.f`) have no field in Sinew: quarantined.
 */

/** Keys of a log day read here. */
export const LEGACY_WELLNESS_DAY_KEYS: ReadonlySet<string> = new Set(["sleep", "rhr", "hrv", "water", "jr"]);
const JR_KNOWN = new Set(["p", "m", "e", "s", "f", "n", "d", "t"]);
const JOURNAL: readonly (readonly [string, "productivity" | "mood" | "energy" | "stress"])[] = [
  ["p", "productivity"],
  ["m", "mood"],
  ["e", "energy"],
  ["s", "stress"],
];

type Numeric = "restingHeartRate" | "hrv" | "sleepMinutes" | "waterMl";

/** What the old Engine would show for a day: each value, or `null` when it would not show it. */
export interface LegacyWellnessValues {
  readonly restingHeartRate: number | null;
  readonly hrv: number | null;
  /** Hours, as the old log kept them. */
  readonly sleepHours: number | null;
  readonly waterMl: number | null;
  readonly journal: ReadonlyMap<string, number>;
  readonly note: string | null;
}

const positive = (v: unknown): number | null => {
  const n = numberOf(v);
  return n !== null && n > 0 ? n : null;
};

export function legacyWellnessValues(day: Obj): LegacyWellnessValues {
  const jr = field(day, "jr");
  const journal = new Map<string, number>();
  let note: string | null = null;
  if (isObj(jr)) {
    for (const [k] of JOURNAL) {
      const v = field(jr, k);
      if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5) journal.set(k, v);
    }
    const n = field(jr, "n");
    if (typeof n === "string" && n.trim() !== "") note = n;
  }
  return { restingHeartRate: positive(field(day, "rhr")), hrv: positive(field(day, "hrv")), sleepHours: positive(field(day, "sleep")), waterMl: positive(field(day, "water")), journal, note };
}

/** How many separate values the old Engine would show for a day (a journal value, the note and each reading count as one). */
export function legacyWellnessCount(v: LegacyWellnessValues): number {
  return [v.restingHeartRate, v.hrv, v.sleepHours, v.waterMl].filter((x) => x !== null).length + v.journal.size + (v.note === null ? 0 : 1);
}

/** Imports the readings of one log day into one `daily_wellness` record (path `<day path>#wellness`). */
export function importWellness(b: LegacyPlanBuilder, path: string, day: IsoDate, raw: Obj): void {
  const at = `${path}#wellness`;
  const v = legacyWellnessValues(raw);
  const given: { [F in WellnessField]?: WellnessReadingInput } = {};
  const keep = (f: WellnessField, subPath: string, value: number | null, payload: unknown): void => {
    if (value === null) return;
    if (!isWellnessValue(f, value)) b.quarantined(`${at}.${subPath}`, `${f}: ${String(value).slice(0, 20)} is not a value Sinew accepts for this reading`, payload);
    else given[f] = { value, source: "user", ...(f === "hrv" ? { method: "unspecified" as const } : {}) };
  };
  const numeric: readonly (readonly [Numeric, string, number | null])[] = [
    ["restingHeartRate", "rhr", v.restingHeartRate],
    ["hrv", "hrv", v.hrv],
    ["sleepMinutes", "sleep", v.sleepHours === null ? null : Math.round(v.sleepHours * 60)],
    ["waterMl", "water", v.waterMl],
  ];
  for (const [f, key, value] of numeric) keep(f, key, value, field(raw, key));

  const jr = field(raw, "jr");
  let note: string | undefined;
  if (isObj(jr)) {
    b.unmappedFields("logm.jr", jr, JR_KNOWN);
    for (const [k, f] of JOURNAL) {
      const value = v.journal.get(k);
      if (value !== undefined) keep(f, `jr.${k}`, value, value);
    }
    if (v.note !== null) {
      const text = v.note.replace(/\s+/g, " ").trim();
      if (text.length > 140) b.quarantined(`${at}.jr.n`, "note longer than the 140 characters of a one-sentence note", field(jr, "n"));
      else note = text;
    }
    if (field(jr, "f") !== undefined && field(jr, "f") !== null) b.quarantined(`${at}.jr.f`, "training feel: Sinew has no field for it yet", field(jr, "f"));
    const sore = field(jr, "d");
    if (Array.isArray(sore) && sore.length > 0) b.quarantined(`${at}.jr.d`, "soreness by body area (levels 1-3): Engine's areas are not mapped to Sinew's muscle groups yet (SNW-3606), so none is guessed", sore);
  }

  if (Object.keys(given).length === 0 && note === undefined) return;
  const input: DailyWellnessInput = { id: b.idFor("daily_wellness", at), day, ...given, ...(note === undefined ? {} : { note }) };
  const made = createDailyWellness(input);
  if (made.ok) b.add("daily_wellness", at, dailyWellnessToData(made.value), Object.fromEntries(["sleep", "rhr", "hrv", "water", "jr"].flatMap((k) => (Object.hasOwn(raw, k) ? [[k, field(raw, k)]] : []))));
  else b.quarantined(at, `daily wellness: ${made.error}`, raw);
}
