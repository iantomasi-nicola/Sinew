import {
  activityFromData,
  dailyStepsFromData,
  dailyWellnessFromData,
  plannedWorkoutFromData,
  weighInFromData,
  type StoredRecord,
} from "@sinew/data";
import type { Activity, DailySteps, DailyWellness, PlannedWorkout, Result, WeighIn } from "@sinew/domain";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { ACTIVITIES, PLANNED, STEPS, WEIGH_INS, WELLNESS } from "./collections";

/** What intervals.icu brought, read back from the local records. Rows that do not pass the bridges are counted, never dropped silently. */
export interface IcuData {
  readonly activities: readonly Activity[];
  /** Every session stored here, whatever recorded it (intervals.icu, by hand, the watch, the app): what «sessioni analoghe» compares. */
  readonly history: readonly Activity[];
  readonly planned: readonly PlannedWorkout[];
  readonly steps: readonly DailySteps[];
  readonly weighIns: readonly WeighIn[];
  readonly wellness: readonly DailyWellness[];
  readonly unreadable: number;
}

export type IcuDataState = { readonly status: "loading" } | { readonly status: "failed"; readonly message: string } | { readonly status: "ready"; readonly data: IcuData };

function valid<T>(records: readonly StoredRecord[], from: (data: unknown) => Result<T, string>, keep: (value: T) => boolean): { readonly values: T[]; readonly unreadable: number } {
  const values: T[] = [];
  let unreadable = 0;
  for (const record of records) {
    const made = from(record.data);
    if (!made.ok) unreadable += 1;
    else if (keep(made.value)) values.push(made.value);
  }
  return { values, unreadable };
}

const newestFirst = (a: string, b: string): number => (a < b ? 1 : a > b ? -1 : 0);

export function useIcuData(runtime: AppRuntime): IcuDataState {
  const activities = useCollection(runtime, ACTIVITIES);
  const planned = useCollection(runtime, PLANNED);
  const steps = useCollection(runtime, STEPS);
  const weighIns = useCollection(runtime, WEIGH_INS);
  const wellness = useCollection(runtime, WELLNESS);
  return useMemo<IcuDataState>(() => {
    const all = [activities, planned, steps, weighIns, wellness];
    const failed = all.find((s) => s.status === "failed");
    if (failed?.status === "failed") return { status: "failed", message: failed.message };
    if (activities.status !== "ready" || planned.status !== "ready" || steps.status !== "ready" || weighIns.status !== "ready" || wellness.status !== "ready") return { status: "loading" };
    const everything = valid(activities.records, activityFromData, () => true);
    const a = { values: everything.values.filter((x) => x.source === "intervals"), unreadable: everything.unreadable };
    const p = valid(planned.records, plannedWorkoutFromData, (x) => x.externalId !== undefined);
    const s = valid(steps.records, dailyStepsFromData, () => true);
    const w = valid(weighIns.records, weighInFromData, (x) => x.source === "intervals");
    const r = valid(wellness.records, dailyWellnessFromData, (x) => [x.restingHeartRate, x.hrv, x.sleepMinutes].some((reading) => reading?.source === "intervals"));
    return {
      status: "ready",
      data: {
        history: [...everything.values].sort((x, y) => newestFirst(`${x.day}${String(x.startMinute ?? 0).padStart(4, "0")}`, `${y.day}${String(y.startMinute ?? 0).padStart(4, "0")}`)),
        activities: [...a.values].sort((x, y) => newestFirst(`${x.day}${String(x.startMinute ?? 0).padStart(4, "0")}`, `${y.day}${String(y.startMinute ?? 0).padStart(4, "0")}`)),
        planned: p.values.sort((x, y) => (`${x.day}${x.startTime ?? ""}` < `${y.day}${y.startTime ?? ""}` ? -1 : 1)),
        steps: s.values.sort((x, y) => newestFirst(x.day, y.day)),
        weighIns: w.values.sort((x, y) => newestFirst(x.day, y.day)),
        wellness: r.values.sort((x, y) => newestFirst(x.day, y.day)),
        // A row that is not an intervals.icu one is not ours to count; only the rows that failed the bridges are.
        unreadable: a.unreadable + p.unreadable + s.unreadable + w.unreadable + r.unreadable,
      },
    };
  }, [activities, planned, steps, weighIns, wellness]);
}
