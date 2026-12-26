import { isIsoDate, type IsoDate } from "@sinew/domain";
import { formatNumber, parseDecimal } from "./format";
import { editableOn, type WeighInRow } from "./records";
import { EMPTY_WELLNESS, TYPED_FIELDS, type WellnessValues } from "./wellness";

/** Typo guards of the form (not physiology): a weight of 7,24 or 724 kg is a slip of the finger, not a weigh-in. */
export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 400;
export const NOTE_MAX = 200;

/** What the fields hold, as typed. */
export interface FormValues {
  readonly day: string;
  readonly weight: string;
  readonly bodyFat: string;
  readonly note: string;
  readonly wellness: WellnessValues;
  /** The person says this weigh-in was not taken under the protocol (SCI-BC-02); left off, nothing is said. */
  readonly outOfProtocol: boolean;
}

export type FieldError = "errDay" | "errWeight" | "errWeightRange" | "errBodyFat" | "errNote";

export interface Checked {
  readonly day: IsoDate;
  /** Absent when the day only records wellness data. */
  readonly weightKg?: number;
  readonly bodyFatPercent?: number;
  readonly note?: string;
  readonly outOfProtocol?: true;
}

export type Validation =
  | { readonly ok: true; readonly value: Checked }
  | { readonly ok: false; readonly errors: Readonly<Partial<Record<"day" | "weight" | "bodyFat" | "note", FieldError>>> };

export function validate(values: FormValues, today: IsoDate): Validation {
  const errors: { day?: FieldError; weight?: FieldError; bodyFat?: FieldError; note?: FieldError } = {};
  const day = isIsoDate(values.day) && values.day <= today ? values.day : null;
  if (day === null) errors.day = "errDay";
  // A day may record only wellness data: the weight can then stay empty (and so must the body fat, which belongs to a weigh-in).
  const wellnessOnly = values.weight.trim() === "" && values.bodyFat.trim() === "" && (TYPED_FIELDS.some((f) => values.wellness[f].trim() !== "") || values.wellness.steps.trim() !== "");
  const weightKg = wellnessOnly ? undefined : parseDecimal(values.weight);
  if (weightKg === null) errors.weight = "errWeight";
  else if (weightKg !== undefined && (weightKg < WEIGHT_MIN_KG || weightKg > WEIGHT_MAX_KG)) errors.weight = "errWeightRange";
  let bodyFatPercent: number | undefined;
  if (values.bodyFat.trim() !== "") {
    const fat = parseDecimal(values.bodyFat);
    if (fat === null || !(fat > 0) || fat > 100) errors.bodyFat = "errBodyFat";
    else bodyFatPercent = fat;
  }
  const note = values.note.trim();
  if (note.length > NOTE_MAX) errors.note = "errNote";
  if (day === null || weightKg === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      day,
      ...(weightKg === undefined ? {} : { weightKg }),
      ...(bodyFatPercent === undefined ? {} : { bodyFatPercent }),
      ...(note === "" ? {} : { note }),
      ...(values.outOfProtocol && weightKg !== undefined ? { outOfProtocol: true as const } : {}),
    },
  };
}

/** The most recent weight on record (latest day; the latest write among equals), whatever its source. */
export function latestRow(rows: readonly WeighInRow[]): WeighInRow | undefined {
  let best: WeighInRow | undefined;
  for (const row of rows) if (best === undefined || row.weighIn.day >= best.weighIn.day) best = row;
  return best;
}

const weightText = (kg: number, locale: string): string => formatNumber(kg, locale, 2);

/**
 * The form for a day. A day with a weigh-in of its own opens it for correction; any other day starts from the last weight
 * (`prefilled`), so the usual morning is one tap.
 */
export function valuesFor(
  day: IsoDate,
  rows: readonly WeighInRow[],
  locale: string,
  wellness: WellnessValues = EMPTY_WELLNESS,
): { readonly values: FormValues; readonly prefilled: boolean } {
  const own = editableOn(rows, day);
  if (own !== undefined) {
    const w = own.weighIn;
    return {
      values: {
        day,
        weight: weightText(w.weightKg, locale),
        bodyFat: w.bodyFatPercent === undefined ? "" : formatNumber(w.bodyFatPercent, locale, 1),
        note: w.note ?? "",
        wellness,
        outOfProtocol: w.outOfProtocol === true,
      },
      prefilled: false,
    };
  }
  const last = latestRow(rows);
  return {
    values: { day, weight: last === undefined ? "" : weightText(last.weighIn.weightKg, locale), bodyFat: "", note: "", wellness, outOfProtocol: false },
    prefilled: last !== undefined,
  };
}

/** The step of the weight buttons and arrow keys, kg. */
export const WEIGHT_STEP_KG = 0.1;

/**
 * One step of the weight field: from what is typed, else from `fallbackKg` (the last weigh-in); `null` when there is nothing to step from.
 * The result stays inside the typo guards and has one decimal, so ten steps from 79,0 are 80,0 and not 79,99999.
 */
export function stepWeightText(text: string, direction: 1 | -1, locale: string, fallbackKg: number | null): string | null {
  const base = parseDecimal(text) ?? fallbackKg;
  if (base === null) return null;
  const next = Math.min(WEIGHT_MAX_KG, Math.max(WEIGHT_MIN_KG, Math.round((base + direction * WEIGHT_STEP_KG) * 10) / 10));
  return formatNumber(next, locale, 1, 1);
}
