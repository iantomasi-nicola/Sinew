import { bodyMeasurementToData, putRecord, removeRecord } from "@sinew/data";
import { createBodyMeasurement, err, ok, type BodyMeasurement, type BodySite, type IsoDate, type Result } from "@sinew/domain";
import type { AppRuntime } from "../../../data/types";

export const BODY_MEASUREMENTS = "body_measurements";

/** What `saveMeasures` did, so «Undo» can put each site back as it was. */
export interface Saved {
  readonly written: readonly { readonly site: BodySite; readonly before: BodyMeasurement | null; readonly after: BodyMeasurement }[];
}

/**
 * Saves the filled sites of one day. A site already saved that day is replaced (same record), never duplicated; a site left
 * empty is not touched. Every value goes through the domain factory first: if one is invalid nothing is written.
 */
export async function saveMeasures(
  runtime: AppRuntime,
  day: IsoDate,
  values: ReadonlyMap<BodySite, number>,
  existing: ReadonlyMap<BodySite, BodyMeasurement>,
): Promise<Result<Saved, "invalid" | "write">> {
  const { ctx } = runtime.data;
  const made: { site: BodySite; before: BodyMeasurement | null; after: BodyMeasurement }[] = [];
  for (const [site, valueCm] of values) {
    const before = existing.get(site) ?? null;
    const after = createBodyMeasurement({ id: before?.id ?? ctx.newId(), day, site, valueCm });
    if (!after.ok) return err("invalid");
    made.push({ site, before, after: after.value });
  }
  for (const m of made) {
    const put = await putRecord(ctx, { collection: BODY_MEASUREMENTS, id: m.after.id }, bodyMeasurementToData(m.after));
    if (!put.ok) return err("write");
  }
  return ok({ written: made });
}

/** Puts back what was there before: the earlier value, or nothing if the site was new that day. */
export async function undoMeasures(runtime: AppRuntime, saved: Saved): Promise<boolean> {
  const { ctx } = runtime.data;
  for (const w of saved.written) {
    const done = w.before === null ? await removeRecord(ctx, { collection: BODY_MEASUREMENTS, id: w.after.id }) : await putRecord(ctx, { collection: BODY_MEASUREMENTS, id: w.before.id }, bodyMeasurementToData(w.before));
    if (!done.ok) return false;
  }
  return true;
}
