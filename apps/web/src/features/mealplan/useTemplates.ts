import { weekTemplateFromData } from "@sinew/data";
import type { WeekTemplate } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows, type Unreadable } from "../pantry/read";
import { TEMPLATES_COLLECTION } from "./actions";

export interface Templates {
  /** Loaded; until then the sheets say nothing about templates (an empty list would claim there are none). */
  readonly ready: boolean;
  /** By name, so the list does not jump around after a rename. */
  readonly list: readonly WeekTemplate[];
  readonly unreadable: readonly Unreadable[];
}

/** The saved weeks, live. A record the bridge refuses is set aside and reported, never a blank page. */
export function useTemplates(runtime: AppRuntime): Templates {
  const state = useCollection(runtime, TEMPLATES_COLLECTION);
  return useMemo<Templates>(() => {
    if (state.status !== "ready") return { ready: false, list: [], unreadable: [] };
    const read = readRows(TEMPLATES_COLLECTION, state.records, weekTemplateFromData);
    return { ready: true, list: [...read.items].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), unreadable: read.unreadable };
  }, [state]);
}
