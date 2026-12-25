import { bodyMeasurementFromData, type StoredRecord } from "@sinew/data";
import { BODY_SITES, measurementSeries, type BodyMeasurement, type BodySite, type IsoDate, type MeasurementPoint } from "@sinew/domain";

export interface ReadMeasurements {
  readonly items: readonly BodyMeasurement[];
  /** Records that did not pass the bridge: counted and shown, never silently dropped. */
  readonly rejected: number;
}

export function readMeasurements(records: readonly StoredRecord[]): ReadMeasurements {
  const items: BodyMeasurement[] = [];
  let rejected = 0;
  for (const record of records) {
    const made = bodyMeasurementFromData(record.data);
    if (made.ok) items.push(made.value);
    else rejected += 1;
  }
  return { items, rejected };
}

export interface SiteSummary {
  readonly site: BodySite;
  readonly latest: MeasurementPoint | null;
  readonly previous: MeasurementPoint | null;
  /** Latest minus previous, in cm; `null` with fewer than two readings (one reading is not a change, no reading is not zero). */
  readonly deltaCm: number | null;
}

/** One row per site in the fixed order of the tape sheet. */
export function siteSummaries(items: readonly BodyMeasurement[]): readonly SiteSummary[] {
  return BODY_SITES.map((site) => {
    const series = measurementSeries(items, site);
    const latest = series[series.length - 1] ?? null;
    const previous = series[series.length - 2] ?? null;
    return { site, latest, previous, deltaCm: latest !== null && previous !== null ? latest.value - previous.value : null };
  });
}

/** What is already saved for a day, by site: saving the same site again replaces that record instead of adding a second. */
export function dayEntries(items: readonly BodyMeasurement[], day: IsoDate): ReadonlyMap<BodySite, BodyMeasurement> {
  const out = new Map<BodySite, BodyMeasurement>();
  for (const m of items) if (m.day === day) out.set(m.site, m);
  return out;
}
