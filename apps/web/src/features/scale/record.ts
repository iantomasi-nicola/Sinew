import { putRecord, removeRecord, weighInToData, type DataContext } from "@sinew/data";
import { createWeighIn, err, type IsoDate, type Result, type Weighing, type WeighIn } from "@sinew/domain";
import { todayIso } from "../icu/dates";

export const WEIGH_INS = "weigh_ins";

/**
 * The record id of a weighing: a fixed UUID whose last digits are the minute it started (record ids must be UUIDs). Saving the same weighing twice writes the same record, so the day never
 * gets a duplicate; two different people stepping on within one minute are not told apart (a limit, SNW-903).
 */
export function weighInIdFor(weighing: Weighing): string {
  return `5ca1e000-0000-4000-8000-${Math.floor(weighing.startedAtMs / 60_000).toString(16).padStart(12, "0")}`;
}

/**
 * The weigh-in a weighing becomes: its weight, from the scale. The raw impedances are NOT stored here: the weigh-in has no field
 * for them and no body-composition value is derived from them (SNW-902 keeps them once there is a collection for raw measures).
 */
export function weighInOf(weighing: Weighing): Result<WeighIn, "no-weight" | "invalid"> {
  if (weighing.weightKg === undefined) return err("no-weight");
  const made = createWeighIn({ id: weighInIdFor(weighing), day: dayOf(weighing), weightKg: weighing.weightKg, source: "scale" });
  return made.ok ? made : err("invalid");
}

export function dayOf(weighing: Weighing): IsoDate {
  return todayIso(weighing.startedAtMs);
}

/** Writes the weigh-in; resolves to its id, or `null` when it could not be written. */
export async function saveWeighing(ctx: DataContext, weighing: Weighing): Promise<string | null> {
  const made = weighInOf(weighing);
  if (!made.ok) return null;
  const put = await putRecord(ctx, { collection: WEIGH_INS, id: made.value.id }, weighInToData(made.value));
  return put.ok ? made.value.id : null;
}

export async function undoSaved(ctx: DataContext, id: string): Promise<boolean> {
  return (await removeRecord(ctx, { collection: WEIGH_INS, id })).ok;
}
