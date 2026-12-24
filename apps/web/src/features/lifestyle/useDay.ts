import { isIsoDate, type IsoDate } from "@sinew/domain";
import { useCallback } from "react";
import { useSearchParams } from "react-router";
import type { AppRuntime } from "../../data/types";
import { todayIso } from "../checkin/format";

/** The day a screen is about: `?day=YYYY-MM-DD` (an address, so Back and a reload keep it), today when absent or not a real day or in the future. */
export function useDay(runtime: AppRuntime): { readonly today: IsoDate; readonly day: IsoDate; readonly setDay: (day: IsoDate) => void } {
  const [params, setParams] = useSearchParams();
  const today = todayIso(runtime.data.ctx.now());
  const raw = params.get("day");
  const day = raw !== null && isIsoDate(raw) && raw <= today ? raw : today;
  const setDay = useCallback(
    (next: IsoDate) =>
      setParams((p) => {
        const out = new URLSearchParams(p);
        if (next === today) out.delete("day");
        else out.set("day", next);
        return out;
      }, { replace: true }),
    [setParams, today],
  );
  return { today, day, setDay };
}
