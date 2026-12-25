import { useCallback, useState, type CSSProperties, type RefCallback } from "react";
import { z } from "zod";

/*
  Today draws its parts in the order the data arrives, and each part keeps the room of its placeholder. A placeholder cannot know how
  tall the part will be: an empty state is short, a day full of meals is tall, and a fixed guess is wrong for one of the two (and every
  wrong guess pushes the parts below it, which Lighthouse counts as layout shift). So the placeholder takes the height the part had
  last time on this device, and the height of the empty state on a first visit. Per device, never synced: a convenience like the draft
  of a form, read through Zod, every access in try/catch.
*/
const KEY = "sinew.today.heights";
const MIN_REM = 3;
const MAX_REM = 60;
const HeightsSchema = z.record(z.string(), z.number().min(MIN_REM).max(MAX_REM));

/** The parts of Today that are drawn after their data, with the height (rem) of their empty state, title included: the first visit, and the audit's. */
export const FALLBACK_REM = { meals: 16.5, workout: 12.5, weight: 13.875 } as const;
export type ReservedPart = keyof typeof FALLBACK_REM;

function readAll(): Record<string, number> {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return {};
    const parsed = HeightsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** The height (rem) the part had last time, or the one of its empty state. */
export function reservedRem(part: ReservedPart): number {
  return readAll()[part] ?? FALLBACK_REM[part];
}

/** Remembers the height (rem) of a part once it is drawn; a height outside what a part can be (a hidden or broken layout) is not kept. */
export function rememberRem(part: ReservedPart, rem: number): void {
  if (!Number.isFinite(rem) || rem < MIN_REM || rem > MAX_REM) return;
  const rounded = Math.round(rem * 100) / 100;
  const all = readAll();
  if (all[part] === rounded) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [part]: rounded }));
  } catch {
    // storage blocked or full: the placeholder keeps the empty-state height
  }
}

/** `height` for the placeholder of a part (`room` sets it as `--room` for one that reserves its whole column), and the `ref` to put on the element that holds the part once it is drawn. */
export function useReserved(part: ReservedPart): { readonly height: string; readonly room: CSSProperties; readonly ref: RefCallback<HTMLElement> } {
  const [rem] = useState(() => reservedRem(part));
  const ref = useCallback<RefCallback<HTMLElement>>(
    (element) => {
      if (element === null) return;
      const measure = (): void => rememberRem(part, element.getBoundingClientRect().height / (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16));
      measure();
      if (typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => observer.disconnect();
    },
    [part],
  );
  return { height: `${rem}rem`, room: { "--room": `${rem}rem` } as CSSProperties, ref };
}
