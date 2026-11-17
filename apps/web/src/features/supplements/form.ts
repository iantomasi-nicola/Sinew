import { createSupplement, err, ok, type IsoDate, type Result, type Supplement, type SupplementError } from "@sinew/domain";

/** What the sheet holds while the person types. The text fields stay text until Save, where the domain factory has the last word. */
export interface FormValues {
  readonly name: string;
  readonly dose: string;
  /** Time tokens: meal moments and clock times, in the order they were added. */
  readonly times: readonly string[];
  /** Weekdays 0 = Monday ... 6 = Sunday; empty = every day. */
  readonly days: readonly number[];
  /** Whole doses as typed; empty = not counted. */
  readonly stock: string;
  readonly withFood: boolean;
  readonly active: boolean;
  readonly since: IsoDate | null;
}

export const EMPTY_VALUES: FormValues = { name: "", dose: "", times: [], days: [], stock: "", withFood: false, active: true, since: null };

export function valuesFor(s: Supplement): FormValues {
  return {
    name: s.name,
    dose: s.dose ?? "",
    times: s.times,
    days: s.days,
    stock: s.stock === undefined ? "" : String(s.stock),
    withFood: s.withFood,
    active: s.active,
    since: s.since ?? null,
  };
}

/** Adds the value when it is not there, removes it when it is. */
export function toggled<T>(list: readonly T[], value: T): readonly T[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

/** The supplement for the form, or the code of the first thing wrong (the domain factory's own codes). */
export function buildSupplement(values: FormValues, id: string): Result<Supplement, SupplementError> {
  const stockText = values.stock.trim();
  if (stockText !== "" && !/^\d+$/.test(stockText)) return err("invalid-stock");
  const made = createSupplement({
    id,
    name: values.name,
    times: values.times,
    days: values.days,
    withFood: values.withFood,
    active: values.active,
    ...(values.dose.trim() === "" ? {} : { dose: values.dose }),
    ...(stockText === "" ? {} : { stock: Number(stockText) }),
    ...(values.since === null ? {} : { since: values.since }),
  });
  return made.ok ? ok(made.value) : made;
}
