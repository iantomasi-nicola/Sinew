import type { z } from "zod";

/*
  Unsaved work is kept in localStorage, one entry per route (path and query), so closing the tab or losing the
  battery never costs what was typed. Storage can be blocked or full: every access is guarded and the screens work
  without it. What comes back is untrusted text, so it is read through a schema; a draft that does not fit is dropped.
*/

const PREFIX = "sinew.draft.";

function storageKey(route: string): string {
  return `${PREFIX}${route}`;
}

export function readDraft<T>(route: string, schema: z.ZodType<T>): T | null {
  try {
    const raw = localStorage.getItem(storageKey(route));
    if (raw === null) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data;
    clearDraft(route);
    return null;
  } catch {
    return null;
  }
}

export function writeDraft(route: string, value: unknown): void {
  try {
    localStorage.setItem(storageKey(route), JSON.stringify(value));
  } catch {
    // Not kept: the screen goes on, only the safety net is missing.
  }
}

export function clearDraft(route: string): void {
  try {
    localStorage.removeItem(storageKey(route));
  } catch {
    // Nothing to remove.
  }
}

export function hasDraft(route: string): boolean {
  try {
    return localStorage.getItem(storageKey(route)) !== null;
  } catch {
    return false;
  }
}
