import { compareHlc, weighInFromData, type StoredRecord } from "@sinew/data";
import { weightSeries, type IsoDate, type WeighIn } from "@sinew/domain";

export const WEIGH_INS = "weigh_ins";

/** A weigh-in with the stamp of the record it was read from: the stamp orders writes, the day orders the calendar. */
export interface WeighInRow {
  readonly weighIn: WeighIn;
  readonly hlc: string;
}

export interface ReadWeighIns {
  /** Oldest write first. Several weigh-ins on one day are therefore resolved by the domain in a way that does not depend on listing order. */
  readonly rows: readonly WeighInRow[];
  /** Records that did not pass the bridge: counted and shown, never silently dropped. */
  readonly rejected: number;
}

export function readWeighIns(records: readonly StoredRecord[]): ReadWeighIns {
  const rows: WeighInRow[] = [];
  let rejected = 0;
  for (const record of records) {
    const made = weighInFromData(record.data);
    if (made.ok) rows.push({ weighIn: made.value, hlc: record.hlc });
    else rejected += 1;
  }
  rows.sort((a, b) => compareHlc(a.hlc, b.hlc));
  return { rows, rejected };
}

/** The weigh-in that a correction or a delete acts on: the latest write of that day that is not read from intervals.icu (those belong to the import). */
export function editableOn(rows: readonly WeighInRow[], day: IsoDate): WeighInRow | undefined {
  return rows.filter((r) => r.weighIn.day === day && r.weighIn.source !== "intervals").at(-1);
}

/**
 * Whether the day counts with another weight than this row's. The domain decides (`weightSeries`: a typed or scale
 * weight is never replaced by one from intervals.icu, and among equals the latest write wins); this only asks it.
 */
export function isReplaced(rows: readonly WeighInRow[], row: WeighInRow): boolean {
  const day = row.weighIn.day;
  const series = weightSeries(rows.map((r) => r.weighIn), day, day);
  return series.ok && series.value[0]?.weightKg !== row.weighIn.weightKg;
}
