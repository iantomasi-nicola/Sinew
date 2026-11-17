import { supplementFromData, supplementIntakeFromData } from "@sinew/data";
import { DEFAULT_MEAL_TIMES, type MealTimes, type Moment, type Supplement, type SupplementIntake } from "@sinew/domain";
import { useEffect, useMemo, useState } from "react";
import { useCollection, type CollectionState } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { todayOf } from "../pantry/kitchen";
import { readRows } from "../pantry/read";

export const SUPPLEMENTS = "supplements";
export const SUPPLEMENT_INTAKES = "supplement_intakes";

/** The person's calendar day and the minute of that day for an instant, in their own time zone (the domain never reads the clock). */
export function momentOf(epochMs: number): Moment {
  const date = new Date(epochMs);
  return { day: todayOf(epochMs), minutes: date.getHours() * 60 + date.getMinutes() };
}

/** «Now», read again every minute and when the app comes back to the foreground, so a dose becomes «due» without a reload. */
export function useMoment(runtime: AppRuntime): Moment {
  const [moment, setMoment] = useState(() => momentOf(runtime.data.ctx.now()));
  useEffect(() => {
    const refresh = (): void => {
      const next = momentOf(runtime.data.ctx.now());
      // Same minute: keep the same object, so nothing that depends on it is worked out again.
      setMoment((current) => (current.day === next.day && current.minutes === next.minutes ? current : next));
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [runtime]);
  return moment;
}

export type SupplementsState =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly message: string }
  | {
      readonly status: "ready";
      readonly supplements: readonly Supplement[];
      readonly intakes: readonly SupplementIntake[];
      /** Rows the bridges refused: left out of every figure and counted for a quiet note. */
      readonly unreadable: number;
      /** The person's usual times of the day: the defaults until SNW-1101 gives them a setting. */
      readonly meals: MealTimes;
    };

function failure(states: readonly CollectionState[]): string | null {
  for (const state of states) if (state.status === "failed") return state.message;
  return null;
}

/** The two collections as domain values, live. */
export function useSupplements(runtime: AppRuntime): SupplementsState {
  const defs = useCollection(runtime, SUPPLEMENTS);
  const ticks = useCollection(runtime, SUPPLEMENT_INTAKES);
  return useMemo<SupplementsState>(() => {
    const failed = failure([defs, ticks]);
    if (failed !== null) return { status: "failed", message: failed };
    if (defs.status !== "ready" || ticks.status !== "ready") return { status: "loading" };
    const s = readRows(SUPPLEMENTS, defs.records, supplementFromData);
    const i = readRows(SUPPLEMENT_INTAKES, ticks.records, supplementIntakeFromData);
    return { status: "ready", supplements: s.items, intakes: i.items, unreadable: s.unreadable.length + i.unreadable.length, meals: DEFAULT_MEAL_TIMES };
  }, [defs, ticks]);
}
