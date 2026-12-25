import { journalEntryFromData, sorenessDayFromData, type StoredRecord } from "@sinew/data";
import type { DailyWellness, IsoDate, JournalEntry, SorenessDay } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows } from "../pantry/read";
import { readWellness, WELLNESS } from "../checkin/wellness";

export const JOURNAL = "journal_entries";
export const SORENESS = "soreness_days";

export type Loaded<T> = { readonly status: "loading" } | { readonly status: "failed" } | ({ readonly status: "ready"; readonly unreadable: number } & T);

/** The journal notes, live. Rows the bridge refuses are counted, never hidden. */
export function useJournal(runtime: AppRuntime): Loaded<{ readonly entries: readonly JournalEntry[] }> {
  const state = useCollection(runtime, JOURNAL);
  return useMemo(() => {
    if (state.status !== "ready") return { status: state.status };
    const rows = readRows(JOURNAL, state.records, journalEntryFromData);
    return { status: "ready", entries: rows.items, unreadable: rows.unreadable.length };
  }, [state]);
}

/** The soreness records as one per day (the latest write of a day wins). Rows the bridge refuses are counted. */
export function readSorenessDays(records: readonly StoredRecord[]): { readonly days: ReadonlyMap<IsoDate, SorenessDay>; readonly unreadable: number } {
  const ordered = [...records].sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : 0));
  const days = new Map<IsoDate, SorenessDay>();
  let unreadable = 0;
  for (const record of ordered) {
    const made = sorenessDayFromData(record.data);
    if (made.ok) days.set(made.value.day, made.value);
    else unreadable += 1;
  }
  return { days, unreadable };
}

/** The soreness answers, one per day (the latest write of a day wins), live. */
export function useSoreness(runtime: AppRuntime): Loaded<{ readonly days: ReadonlyMap<IsoDate, SorenessDay> }> {
  const state = useCollection(runtime, SORENESS);
  return useMemo(() => {
    if (state.status !== "ready") return { status: state.status };
    return { status: "ready", ...readSorenessDays(state.records) };
  }, [state]);
}

/** The check-in's daily wellness (the same records the Check-in writes), live. */
export function useWellnessDays(runtime: AppRuntime): Loaded<{ readonly days: ReadonlyMap<IsoDate, DailyWellness> }> {
  const state = useCollection(runtime, WELLNESS);
  return useMemo(() => {
    if (state.status !== "ready") return { status: state.status };
    const read = readWellness(state.records);
    return { status: "ready", days: read.byDay, unreadable: read.rejected };
  }, [state]);
}

