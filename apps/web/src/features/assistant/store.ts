import { ASSISTANT_CATEGORIES, ASSISTANT_MAX_QUESTION } from "@sinew/domain";
import { ASSISTANT_COLLECTION, assistantExchangeFromData, putRecord, removeRecord, type AssistantExchange } from "@sinew/data";
import { useMemo } from "react";
import { z } from "zod";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";

export type Exchanges = { readonly status: "loading" } | { readonly status: "failed" } | { readonly status: "ready"; readonly items: readonly AssistantExchange[]; readonly unreadable: number };

/** The exchanges kept on this device, newest first. */
export function useExchanges(runtime: AppRuntime): Exchanges {
  const state = useCollection(runtime, ASSISTANT_COLLECTION);
  return useMemo(() => {
    if (state.status !== "ready") return { status: state.status };
    const items: AssistantExchange[] = [];
    let unreadable = 0;
    for (const record of state.records) {
      const read = assistantExchangeFromData(record.data);
      if (read.ok) items.push(read.value);
      else unreadable += 1;
    }
    return { status: "ready", items: items.sort((a, b) => b.askedAtMs - a.askedAtMs), unreadable };
  }, [state]);
}

const key = (id: string) => ({ collection: ASSISTANT_COLLECTION, id });

export const saveExchange = async (runtime: AppRuntime, exchange: AssistantExchange): Promise<boolean> => (await putRecord(runtime.data.ctx, key(exchange.id), JSON.parse(JSON.stringify(exchange)))).ok;

/** Removes them for good (a local collection leaves no trace); the caller keeps them to undo. */
export async function removeExchanges(runtime: AppRuntime, exchanges: readonly AssistantExchange[]): Promise<boolean> {
  let done = true;
  for (const exchange of exchanges) done = (await removeRecord(runtime.data.ctx, key(exchange.id))).ok && done;
  return done;
}

/** What is remembered between visits: the question being written and the kinds of data ticked last. The notes are never remembered. */
const DRAFT_KEY = "sinew.assistant.draft";
const DraftSchema = z.object({ question: z.string().max(ASSISTANT_MAX_QUESTION), categories: z.array(z.enum(ASSISTANT_CATEGORIES)) });
export type Draft = z.infer<typeof DraftSchema>;

export function readDraft(): Draft {
  try {
    const read = DraftSchema.safeParse(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null"));
    if (read.success) return read.data;
  } catch {
    /* A draft that cannot be read is no draft. */
  }
  return { question: "", categories: [] };
}

export function writeDraft(draft: Draft): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* No room or no storage: the draft lives as long as the screen. */
  }
}
