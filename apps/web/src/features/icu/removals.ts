import { useSyncExternalStore } from "react";
import { z } from "zod";

/*
  What the last read concluded about sessions that are no longer on intervals.icu, on this device: nothing to say, «I could not be sure, so I
  removed nothing», or «too many at once, you decide» with their ids. Only ids and a word: the sessions are in the archive. Kept in localStorage
  like the rest of the state of intervals.icu, but apart from it, because the first screen reads that one and never needs this.
*/
const KEY = "sinew.icu.removals";

const RemovalsSchema = z.object({ kind: z.enum(["none", "incomplete", "empty-answer", "confirm"]), ids: z.array(z.string().max(64)).max(10_000) });
export type Removals = Readonly<{ kind: z.infer<typeof RemovalsSchema>["kind"]; ids: readonly string[] }>;

export const NO_REMOVALS: Removals = { kind: "none", ids: [] };

function read(): Removals {
  try {
    const parsed = RemovalsSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return parsed.success ? parsed.data : NO_REMOVALS;
  } catch {
    return NO_REMOVALS;
  }
}

let current: Removals | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getRemovals = (): Removals => (current ??= read());

export function setRemovals(next: Removals): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Not kept: the screens still show it for this session, and the next read finds it out again.
  }
  current = next;
  for (const listener of listeners) listener();
}

/** Forget the memory of this module and read the device again (tests). */
export function resetRemovals(): void {
  current = null;
}

export const useRemovals = (): Removals => useSyncExternalStore(subscribe, getRemovals);
