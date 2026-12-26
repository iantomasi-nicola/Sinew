import { dailyStepsFromData, dailyWellnessFromData, type StoredRecord } from "@sinew/data";
import {
  createDailySteps,
  createDailyWellness,
  isWellnessValue,
  preferredSteps,
  WELLNESS_FIELDS,
  type DailySteps,
  type DailyWellness,
  type DailyWellnessInput,
  type HrvMethod,
  type IsoDate,
  type WellnessField,
  type WellnessReading,
  type WellnessReadingInput,
} from "@sinew/domain";
import { formatNumber, parseDecimal } from "./format";

export const WELLNESS = "daily_wellness";
export const STEPS = "daily_steps";

/**
 * The fields the check-in lets a person type, in screen order. Sleep is typed in hours, the record keeps whole minutes. The old overall soreness
 * (`doms`) is not typed here any more: it lives with the soreness by group (SNW-2806) and is carried over untouched until it is moved.
 */
export const TYPED_FIELDS = ["sleepMinutes", "restingHeartRate", "hrv", "waterMl"] as const satisfies readonly WellnessField[];
export type TypedField = (typeof TYPED_FIELDS)[number];

/** What the wellness fields hold, as typed. Empty means «not recorded», never 0. */
export type WellnessValues = Readonly<Record<TypedField | "steps", string>>;
export const EMPTY_WELLNESS: WellnessValues = { sleepMinutes: "", restingHeartRate: "", hrv: "", waterMl: "", steps: "" };

/** One record per day is the rule: the latest write of a day wins. Unreadable records are counted, not hidden. */
export function readWellness(records: readonly StoredRecord[]): { readonly byDay: ReadonlyMap<IsoDate, DailyWellness>; readonly rejected: number } {
  const ordered = [...records].sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0));
  const byDay = new Map<IsoDate, DailyWellness>();
  let rejected = 0;
  for (const record of ordered) {
    const made = dailyWellnessFromData(record.data);
    if (made.ok) byDay.set(made.value.day, made.value);
    else rejected += 1;
  }
  return { byDay, rejected };
}

/** The steps of each day: the device's total (intervals.icu) when there is one, else the one the person typed (SNW-660). Unreadable records are skipped. */
export function readSteps(records: readonly StoredRecord[]): ReadonlyMap<IsoDate, DailySteps> {
  const all: DailySteps[] = [];
  for (const record of records) {
    const made = dailyStepsFromData(record.data);
    if (made.ok) all.push(made.value);
  }
  return preferredSteps(all);
}

/** A typed step count: `null` when empty (not recorded, never 0), `"bad"` unless a whole number the domain accepts. */
export function parseSteps(raw: string): number | null | "bad" {
  const text = raw.trim();
  if (text === "") return null;
  // Only a thousands separator is accepted («8.123», «8 123»): «1,5» is not a count of steps.
  if (!/^(\d+|\d{1,3}([.,\s\u00a0\u202f]\d{3})+)$/.test(text)) return "bad";
  const n = Number(text.replace(/\D/g, ""));
  return createDailySteps({ id: "check", day: "2026-01-01" as IsoDate, steps: n }).ok ? n : "bad";
}

export type StepsPlan =
  | { readonly kind: "none" }
  | { readonly kind: "put"; readonly data: DailySteps }
  | { readonly kind: "remove"; readonly before: DailySteps }
  | { readonly kind: "bad" };

/** What saving a day does to its typed steps. A device total is never edited or removed from here; an empty field removes only a typed one. */
export function planSteps(day: IsoDate, raw: string, before: DailySteps | undefined, newId: () => string): StepsPlan {
  if (before?.source === "intervals") return { kind: "none" };
  const parsed = parseSteps(raw);
  if (parsed === "bad") return { kind: "bad" };
  if (parsed === null) return before === undefined ? { kind: "none" } : { kind: "remove", before };
  if (before !== undefined && before.steps === parsed) return { kind: "none" };
  const made = createDailySteps({ id: before?.id ?? newId(), day, steps: parsed, source: "user" });
  return made.ok ? { kind: "put", data: made.value } : { kind: "bad" };
}

const text = (field: TypedField, value: number, locale: string): string => {
  if (field === "sleepMinutes") return formatNumber(Math.round((value / 60) * 100) / 100, locale, 2);
  return formatNumber(value, locale, field === "hrv" ? 1 : 0);
};

/** The fields of a day as text, from what is stored for it. */
export function wellnessValuesFor(entry: DailyWellness | undefined, locale: string, steps?: DailySteps): WellnessValues {
  const typedSteps = steps?.source === "user" ? formatNumber(steps.steps, locale, 0) : "";
  if (entry === undefined) return { ...EMPTY_WELLNESS, steps: typedSteps };
  const out: Record<TypedField | "steps", string> = { ...EMPTY_WELLNESS, steps: typedSteps };
  for (const field of TYPED_FIELDS) {
    const reading = entry[field];
    if (reading !== undefined) out[field] = text(field, reading.value, locale);
  }
  return out;
}

export type WellnessErrors = Partial<Record<TypedField, "errWellness">>;

/** A typed value in the unit of the record: `null` when empty, `"bad"` when not acceptable for the field. */
function parseField(field: TypedField, raw: string): number | null | "bad" {
  if (raw.trim() === "") return null;
  const n = parseDecimal(raw);
  if (n === null) return "bad";
  const value = field === "sleepMinutes" ? Math.round(n * 60) : n;
  return isWellnessValue(field, value) ? value : "bad";
}

export function carry(r: WellnessReading): WellnessReadingInput {
  return {
    value: r.value,
    source: r.source,
    ...(r.method === undefined ? {} : { method: r.method }),
    ...(r.alternative === undefined ? {} : { alternative: { value: r.alternative.value, source: r.alternative.source, ...(r.alternative.method === undefined ? {} : { method: r.alternative.method }) } }),
  };
}

export type Built =
  | { readonly ok: true; readonly input: DailyWellnessInput | null; readonly changed: boolean }
  | { readonly ok: false; readonly errors: WellnessErrors };

/**
 * The day's record after the person's edits. A field left empty stays as it was if a device wrote it (intervals.icu)
 * and is removed if the person had typed it; a typed value equal to the stored one changes nothing; a typed value over
 * a device's different one is the person's, with the device's kept as the alternative (the domain's rule).
 * `input` is `null` when nothing is left recorded for the day.
 */
export function buildWellness(id: string, day: IsoDate, values: WellnessValues, before: DailyWellness | undefined): Built {
  const errors: { -readonly [F in TypedField]?: "errWellness" } = {};
  const parsed: { -readonly [F in TypedField]?: number | null } = {};
  for (const field of TYPED_FIELDS) {
    const p = parseField(field, values[field]);
    if (p === "bad") errors[field] = "errWellness";
    else parsed[field] = p;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const readings: { [F in WellnessField]?: WellnessReadingInput } = {};
  let changed = false;
  for (const field of WELLNESS_FIELDS) {
    const kept = before?.[field];
    const typed = (TYPED_FIELDS as readonly WellnessField[]).includes(field) ? (parsed[field as TypedField] ?? null) : undefined;
    if (typed === undefined) {
      // A field this form does not show (mood, energy...): carried over as stored.
      if (kept !== undefined) readings[field] = carry(kept);
      continue;
    }
    if (typed === null) {
      if (kept === undefined) continue;
      if (kept.source === "user") changed = true;
      else readings[field] = carry(kept);
      continue;
    }
    if (kept !== undefined && kept.value === typed) {
      readings[field] = carry(kept);
      continue;
    }
    changed = true;
    const method: HrvMethod | undefined = field === "hrv" ? (kept?.method ?? "unspecified") : undefined;
    const remote =
      kept === undefined ? undefined : kept.source !== "user" ? { value: kept.value, source: kept.source, method: kept.method } : kept.alternative === undefined ? undefined : { value: kept.alternative.value, source: kept.alternative.source, method: kept.alternative.method };
    readings[field] = {
      value: typed,
      source: "user",
      ...(method === undefined ? {} : { method }),
      ...(remote !== undefined && remote.value !== typed
        ? { alternative: { value: remote.value, source: remote.source, ...(remote.method === undefined ? {} : { method: remote.method }) } }
        : {}),
    };
  }
  const input: DailyWellnessInput = { id, day, ...readings, ...(before?.note === undefined ? {} : { note: before.note }) };
  const made = createDailyWellness(input);
  if (!made.ok) return { ok: false, errors: { sleepMinutes: "errWellness" } };
  const empty = WELLNESS_FIELDS.every((f) => made.value[f] === undefined) && made.value.note === undefined;
  return { ok: true, input: empty ? null : input, changed };
}

/** How far one arrow key (or one tap on the water stepper) moves each field, in the unit it is typed in (sleep in hours). */
export const WELLNESS_STEP: Readonly<Record<TypedField, number>> = { sleepMinutes: 0.25, restingHeartRate: 1, hrv: 1, waterMl: 250 };

/**
 * The text of a field after one step up or down, or `null` when there is nothing to step from or the result is not acceptable. A field
 * with nothing in it steps from `from` (the last value the person had); only water starts from nothing, as nothing drunk. «Not recorded» is
 * never turned into a number by a key press.
 */
export function stepWellness(field: TypedField, raw: string, direction: 1 | -1, locale: string, from?: string): string | null {
  const typed = parseDecimal(raw);
  const base = typed ?? (raw.trim() !== "" ? null : (parseDecimal(from ?? "") ?? (field === "waterMl" ? 0 : null)));
  if (base === null) return null;
  const next = Math.round((base + direction * WELLNESS_STEP[field]) * 100) / 100;
  if (!isWellnessValue(field, field === "sleepMinutes" ? Math.round(next * 60) : next)) return null;
  return formatNumber(next, locale, field === "sleepMinutes" ? 2 : field === "hrv" ? 1 : 0);
}

const DAY_MS = 86_400_000;
const utcDay = (day: IsoDate): number => Date.parse(`${day}T00:00:00Z`);

/**
 * Whether the person typed sleep, heart rate, HRV or water on one of the `within` days before `day`. Someone who does it every morning
 * finds the section already open (one tap less); someone who never does keeps it closed. A reading a device wrote does not count: it is
 * not a habit of the person's.
 */
export function keepsAHabit(byDay: ReadonlyMap<IsoDate, DailyWellness>, day: IsoDate, within: number): boolean {
  return [...byDay.values()].some((entry) => {
    const ago = Math.round((utcDay(day) - utcDay(entry.day)) / DAY_MS);
    return ago >= 1 && ago <= within && TYPED_FIELDS.some((field) => entry[field]?.source === "user");
  });
}
