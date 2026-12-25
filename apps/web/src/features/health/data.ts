import { healthMeasureFromData, healthMeasureToData, putRecord, removeRecord, type DataContext } from "@sinew/data";
import { createHealthMeasure, err, ok, sortHealth, type HealthMeasure, type HealthMeasureInput, type Result } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows } from "../pantry/read";

export const HEALTH = "health_measurements";
export const HEALTH_PATH = "/progress/health";

export type HealthData =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly measures: readonly HealthMeasure[]; readonly unreadable: number };

/** The health measures, live, newest first. Rows the bridge refuses are counted, never hidden. */
export function useHealth(runtime: AppRuntime): HealthData {
  const state = useCollection(runtime, HEALTH);
  return useMemo<HealthData>(() => {
    if (state.status !== "ready") return { status: state.status };
    const rows = readRows(HEALTH, state.records, healthMeasureFromData);
    return { status: "ready", measures: sortHealth(rows.items), unreadable: rows.unreadable.length };
  }, [state]);
}

/** Create or replace a measure. The error is a domain code, or `write` when the archive refused it. */
export async function saveHealth(ctx: DataContext, input: HealthMeasureInput): Promise<Result<HealthMeasure, string>> {
  const made = createHealthMeasure(input);
  if (!made.ok) return made;
  const written = await putRecord(ctx, { collection: HEALTH, id: made.value.id }, healthMeasureToData(made.value));
  return written.ok ? ok(made.value) : err("write");
}

export async function deleteHealth(ctx: DataContext, id: string): Promise<boolean> {
  return (await removeRecord(ctx, { collection: HEALTH, id })).ok;
}
