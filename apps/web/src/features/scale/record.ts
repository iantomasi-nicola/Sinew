import { putRecords, removeRecord, SCALE_MEASUREMENTS_COLLECTION, scaleMeasurementToData, weighInToData, type DataContext } from "@sinew/data";
import { createScaleMeasurement, createWeighIn, err, ok, weighingToMeasurementInput, type IsoDate, type Result, type ScaleMeasurement, type Weighing, type WeighIn } from "@sinew/domain";
import { todayIso } from "../icu/dates";

export const WEIGH_INS = "weigh_ins";
export { SCALE_MEASUREMENTS_COLLECTION };

/**
 * The window in which a weighing starts out «in protocol» (SCI-BC-02: morning, fasted, after the toilet, before drinking and
 * training), local minutes of the day, inclusive. A product default the person confirms or turns off with one tap: the scale
 * cannot know whether they ate. Not a physiological threshold.
 */
export const PROTOCOL_MORNING = Object.freeze({ fromMinute: 4 * 60, toMinute: 11 * 60 - 1 });

/**
 * The record id of a weighing: a fixed UUID whose last digits are the minute it started (record ids must be UUIDs). Saving the same weighing twice writes the same record, so the day never
 * gets a duplicate; two different people stepping on within one minute are not told apart (a limit, SNW-903).
 * The weigh-in and the raw measurement of one weighing share it (two collections, one weighing).
 */
export function weighInIdFor(weighing: Weighing): string {
  return `5ca1e000-0000-4000-8000-${Math.floor(weighing.startedAtMs / 60_000).toString(16).padStart(12, "0")}`;
}

/** The weigh-in a weighing becomes: its weight, from the scale. Nothing derived. */
export function weighInOf(weighing: Weighing): Result<WeighIn, "no-weight" | "invalid"> {
  if (weighing.weightKg === undefined) return err("no-weight");
  const made = createWeighIn({ id: weighInIdFor(weighing), day: dayOf(weighing), weightKg: weighing.weightKg, source: "scale" });
  return made.ok ? made : err("invalid");
}

export function dayOf(weighing: Weighing): IsoDate {
  return todayIso(weighing.startedAtMs);
}

/** Local minute of the day the weighing started (0..1439). */
export function minuteOf(weighing: Weighing): number {
  const at = new Date(weighing.startedAtMs);
  return at.getHours() * 60 + at.getMinutes();
}

/** Whether a weighing starts out «in protocol»: inside the morning window. The person has the last word. */
export function startsInProtocol(weighing: Weighing): boolean {
  const minute = minuteOf(weighing);
  return minute >= PROTOCOL_MORNING.fromMinute && minute <= PROTOCOL_MORNING.toMinute;
}

/** The raw measurement a weighing becomes (SNW-902): weight, both impedances and heart rate as broadcast, provenance measured. */
export function measurementOf(weighing: Weighing, standard: boolean): Result<ScaleMeasurement, "no-weight" | "invalid"> {
  const input = weighingToMeasurementInput(weighing, { id: weighInIdFor(weighing), day: dayOf(weighing), minuteOfDay: minuteOf(weighing), standard });
  if (input === null) return err("no-weight");
  const made = createScaleMeasurement(input);
  return made.ok ? ok(made.value) : err("invalid");
}

/** Writes the weigh-in and the raw measurement together (all or nothing); resolves to their id, or `null` when nothing was written. */
export async function saveWeighing(ctx: DataContext, weighing: Weighing, standard: boolean): Promise<string | null> {
  const weighIn = weighInOf(weighing);
  const raw = measurementOf(weighing, standard);
  if (!weighIn.ok || !raw.ok) return null;
  const put = await putRecords(ctx, [
    { key: { collection: WEIGH_INS, id: weighIn.value.id }, data: weighInToData(weighIn.value) },
    { key: { collection: SCALE_MEASUREMENTS_COLLECTION, id: raw.value.id }, data: scaleMeasurementToData(raw.value) },
  ]);
  return put.ok ? weighIn.value.id : null;
}

export async function undoSaved(ctx: DataContext, id: string): Promise<boolean> {
  const weighIn = await removeRecord(ctx, { collection: WEIGH_INS, id });
  const raw = await removeRecord(ctx, { collection: SCALE_MEASUREMENTS_COLLECTION, id });
  return weighIn.ok && raw.ok;
}
