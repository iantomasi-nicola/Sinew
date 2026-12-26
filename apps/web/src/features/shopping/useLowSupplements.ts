import { supplementFromData } from "@sinew/data";
import { stockState, type Supplement } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows } from "../pantry/read";

/** A supplement whose count says it is about to run out (`days` full days left; 0 when the count is zero). */
export interface LowSupplement {
  readonly supplement: Supplement;
  readonly days: number;
}

/** The supplements to buy again, read from the supplements collection (nothing is written here). A supplement that cannot be read is left out. */
export function useLowSupplements(runtime: AppRuntime): readonly LowSupplement[] {
  const supplements = useCollection(runtime, "supplements");
  return useMemo(() => {
    if (supplements.status !== "ready") return [];
    return readRows("supplements", supplements.records, supplementFromData).items.flatMap((supplement) => {
      const stock = stockState(supplement);
      return stock.kind === "empty" ? [{ supplement, days: 0 }] : stock.kind === "low" ? [{ supplement, days: stock.days }] : [];
    });
  }, [supplements]);
}
