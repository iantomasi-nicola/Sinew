import { weightSeries, type IsoDate } from "@sinew/domain";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { readWeighIns, WEIGH_INS } from "../checkin/records";

export interface LastWeight {
  readonly kg: number;
  readonly day: IsoDate;
}

/** The last weight on record, to fill in a field; `null` when there is none, `undefined` while it is being read. */
export function useLastWeight(runtime: AppRuntime): LastWeight | null | undefined {
  const state = useCollection(runtime, WEIGH_INS);
  return useMemo(() => {
    if (state.status === "loading") return undefined;
    if (state.status === "failed") return null;
    const last = weightSeries(readWeighIns(state.records).rows.map((r) => r.weighIn)).at(-1);
    return last === undefined ? null : { kg: last.weightKg, day: last.day };
  }, [state]);
}
