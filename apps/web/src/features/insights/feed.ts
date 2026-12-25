import type { IsoDate, SorenessDay } from "@sinew/domain";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useSoreness, useWellnessDays } from "../lifestyle/data";
import { useBodyData, type BodyData } from "../progress/data";
import { buildLog } from "../training/log";
import { measureValues, trainingInsight, type MeasureValues, type TrainingInsight } from "./model";

export type InsightsFeed =
  | { readonly status: "failed" }
  | { readonly status: "loading" }
  | { readonly status: "diary" }
  | {
      readonly status: "ready";
      readonly data: BodyData;
      readonly values: MeasureValues;
      readonly training: TrainingInsight | null;
      readonly soreness: readonly SorenessDay[];
      /** Records that could not be read, over the three sources. */
      readonly unreadable: number;
    };

/**
 * Everything the trends and the printable recap say comes from here: the same reads and the same functions of `model.ts` for a period ending on `to`.
 * `yesterday` is the last complete day, which the address of a period is checked against.
 */
export function useInsightsFeed(runtime: AppRuntime, to: IsoDate, days: number): InsightsFeed {
  const body = useBodyData(runtime);
  const wellness = useWellnessDays(runtime);
  const soreness = useSoreness(runtime);
  const data = body.status === "ready" ? body.data : null;
  const feelings = wellness.status === "ready" ? wellness.days : null;
  const values = useMemo(() => (data === null || feelings === null ? null : measureValues(data, feelings, to, days)), [data, feelings, to, days]);
  const entries = useMemo(() => (data === null ? [] : buildLog(data.sessions, data.activities).entries), [data]);
  const training = useMemo(() => trainingInsight(entries, to, days), [entries, to, days]);
  if (body.status === "failed" || wellness.status === "failed" || soreness.status === "failed") return { status: "failed" };
  if (data === null || feelings === null || soreness.status !== "ready" || wellness.status !== "ready") return { status: "loading" };
  if (values === null) return { status: "diary" };
  return { status: "ready", data, values, training, soreness: [...soreness.days.values()], unreadable: data.rejected + wellness.unreadable + soreness.unreadable };
}
