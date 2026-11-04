import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { z } from "zod";
import { clearDraft, readDraft, writeDraft } from "./draft";

export interface DraftOptions<T> {
  /** Path and query of the screen: one draft per route. */
  readonly routeKey: string;
  readonly schema: z.ZodType<T>;
  /** What the screen shows when there is nothing to restore: the stored record, or an empty form. */
  readonly baseline: T;
  /** A draft handed over by the screen the person came from. A draft already stored for this route wins over it. */
  readonly seed?: T | null;
  /** True when two values are the same for the person (then there is nothing to keep). */
  readonly same: (a: T, b: T) => boolean;
  /** A result handed over by a screen the person went through (a scan, a photo): applied on top of the draft that was there, which it does not replace wholesale. */
  readonly adopt?: ((previous: T) => T) | null;
}

export interface DraftState<T> {
  readonly draft: T;
  readonly setDraft: Dispatch<SetStateAction<T>>;
  /** The draft differs from the baseline: it is being kept. */
  readonly dirty: boolean;
  /** The draft opened from storage (the person left and came back) and is still being kept. */
  readonly restored: boolean;
  /** What the draft was when the screen opened (restored or seeded), `null` when the screen opened clean. */
  readonly opened: T | null;
  /** Changes whenever the draft is replaced wholesale, so uncontrolled inputs restart from the new values. */
  readonly version: number;
  /** Replaces the draft with a result from a sheet (not from typing): the fields start again from its values. */
  readonly replace: (next: (previous: T) => T) => void;
  /** The explicit way out: back to the baseline, and nothing kept. */
  readonly discard: () => void;
  /** The work is saved or deleted: stop keeping it. */
  readonly finish: () => void;
}

/**
 * Keeps a draft in storage while it differs from the baseline, drops it when it does not, and restores it when the screen
 * opens again. Closing the tab never loses work; only `discard` or `finish` removes it.
 */
export function useDraft<T>({ routeKey, schema, baseline, seed = null, same, adopt = null }: DraftOptions<T>): DraftState<T> {
  const [stored] = useState(() => readDraft(routeKey, schema));
  const [opened] = useState<T | null>(() => (adopt === null ? (stored ?? seed) : adopt(stored ?? seed ?? baseline)));
  const [draft, setDraft] = useState<T>(opened ?? baseline);
  const [version, setVersion] = useState(0);
  const finished = useRef(false);
  const dirty = !same(draft, baseline);

  useEffect(() => {
    if (finished.current) return;
    if (dirty) writeDraft(routeKey, draft);
    else clearDraft(routeKey);
  }, [draft, dirty, routeKey]);

  const discard = useCallback(() => {
    clearDraft(routeKey);
    setDraft(baseline);
    setVersion((v) => v + 1);
  }, [routeKey, baseline]);

  const replace = useCallback((next: (previous: T) => T): void => {
    setDraft(next);
    setVersion((v) => v + 1);
  }, []);

  const finish = useCallback(() => {
    finished.current = true;
    clearDraft(routeKey);
  }, [routeKey]);

  return { draft, setDraft, dirty, restored: stored !== null && dirty, opened, version, replace, discard, finish };
}
