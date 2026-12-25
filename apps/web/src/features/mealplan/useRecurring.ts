import { recurringMealFromData } from "@sinew/data";
import type { RecurringMeal } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows, type Unreadable } from "../pantry/read";
import { RECURRING_COLLECTION } from "./actions";

export interface Recurring {
  /** Loaded; until then nothing is proposed (an empty list would claim there are no rules). */
  readonly ready: boolean;
  /** By name, so the list does not jump around after a change. */
  readonly list: readonly RecurringMeal[];
  readonly unreadable: readonly Unreadable[];
}

/** The recurring meals, live. A record the bridge refuses is set aside and reported, never a blank page. */
export function useRecurring(runtime: AppRuntime): Recurring {
  const state = useCollection(runtime, RECURRING_COLLECTION);
  return useMemo<Recurring>(() => {
    if (state.status !== "ready") return { ready: false, list: [], unreadable: [] };
    const read = readRows(RECURRING_COLLECTION, state.records, recurringMealFromData);
    return { ready: true, list: [...read.items].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), unreadable: read.unreadable };
  }, [state]);
}
