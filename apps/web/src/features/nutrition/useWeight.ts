import { weightSeries, type IsoDate } from "@sinew/domain";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { readWeighIns, WEIGH_INS } from "../checkin/records";

export interface LastWeight {
  readonly kg: number;
  readonly day: IsoDate;
}

/** The last weight on record, to fill in a field; `null` when there is none, `undefined` while it is being read, `"failed"` when it cannot be read. */
export function useLastWeight(runtime: AppRuntime): LastWeight | null | undefined | "failed" {
  const state = useCollection(runtime, WEIGH_INS);
  return useMemo(() => {
    if (state.status === "loading") return undefined;
    if (state.status === "failed") return "failed";
    const all = readWeighIns(state.records).rows.map((r) => r.weighIn);
    const day = all.reduce<IsoDate | null>((latest, w) => (latest === null || w.day > latest ? w.day : latest), null);
    if (day === null) return null;
    // The domain decides which weigh-in of the day counts.
    const point = weightSeries(all, day, day);
    const kg = point.ok ? (point.value[0]?.weightKg ?? null) : null;
    return kg === null ? null : { kg, day };
  }, [state]);
}
