import type { IsoDate } from "@sinew/domain";
import { isIsoDate } from "@sinew/domain";
import type { MealPlace } from "./clipboard";
import type { MealPlanKey } from "./messages";

/*
  The keys of the plan that need no modifier: they act on the entry or the meal that holds the FOCUS (Tab or the arrows put it there), so
  they are a way of working on what is in front of you, never a global shortcut. The Alt+Shift shortcuts of `shortcuts.ts` stay as they
  are; these never take Ctrl, Cmd or Alt (Ctrl+C and Ctrl+V remain the browser's), and they do nothing while typing in a field, with a
  sheet open, or when the focus is not on the plan. One list serves the handler and the «Scorciatoie» sheet.
*/

export type PlanKeyId = "up" | "down" | "add" | "copy" | "paste" | "copyDay" | "pasteDay" | "swap" | "eat" | "skip" | "remove" | "clear";

export interface PlanKey {
  readonly id: PlanKeyId;
  /** How the key is drawn in the list; more than one when either does it. */
  readonly keycaps: readonly string[];
  readonly label: MealPlanKey;
}

export const PLAN_KEYS: readonly PlanKey[] = [
  { id: "up", keycaps: ["↑", "↓"], label: "kb.move" },
  { id: "add", keycaps: ["A"], label: "kb.add" },
  { id: "copy", keycaps: ["C"], label: "kb.copy" },
  { id: "paste", keycaps: ["V"], label: "kb.paste" },
  { id: "copyDay", keycaps: ["Maiusc", "C"], label: "kb.copyDay" },
  { id: "pasteDay", keycaps: ["Maiusc", "V"], label: "kb.pasteDay" },
  { id: "swap", keycaps: ["S"], label: "kb.swap" },
  { id: "eat", keycaps: ["E"], label: "kb.eat" },
  { id: "skip", keycaps: ["X"], label: "kb.skip" },
  { id: "remove", keycaps: ["Canc"], label: "kb.remove" },
  { id: "clear", keycaps: ["Maiusc", "Canc"], label: "kb.clear" },
];

export interface PlanKeyEvent {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly repeat: boolean;
}

const LETTERS: Readonly<Record<string, PlanKeyId>> = { KeyA: "add", KeyC: "copy", KeyV: "paste", KeyS: "swap", KeyE: "eat", KeyX: "skip" };

/** Which key of the plan a key press is, or `null`. Delete (Backspace on a Mac) removes the entry; with Shift it empties the meal. A held key never repeats an action that removes. */
export function planKeyOf(event: PlanKeyEvent): PlanKeyId | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null;
  if (event.key === "ArrowUp" || event.key === "ArrowDown") return event.shiftKey ? null : event.key === "ArrowUp" ? "up" : "down";
  if (event.repeat) return null;
  if (event.key === "Delete" || event.key === "Backspace") return event.shiftKey ? "clear" : "remove";
  if (event.shiftKey) return event.code === "KeyC" ? "copyDay" : event.code === "KeyV" ? "pasteDay" : null;
  return LETTERS[event.code] ?? null;
}

/** What the focus is on: an entry of the plan, a meal, both (an entry is in its meal) or neither. */
export interface PlanFocus {
  readonly item: string | null;
  readonly meal: MealPlace | null;
  /** The day the focus is on: that of the meal or entry, or the one of a day heading (`data-plan-day`). */
  readonly day: IsoDate | null;
}

/** Reads where the focus is from the data attributes of the plan's markup: `data-plan-item` (an entry) and `data-plan-meal` (`day|slot`). */
export function focusOf(target: EventTarget | null): PlanFocus {
  if (!(target instanceof Element)) return { item: null, meal: null, day: null };
  const item = target.closest<HTMLElement>("[data-plan-item]")?.dataset["planItem"] ?? null;
  const raw = target.closest<HTMLElement>("[data-plan-meal]")?.dataset["planMeal"] ?? null;
  const meal = raw === null ? null : parseMeal(raw);
  const head = target.closest<HTMLElement>("[data-plan-day]")?.dataset["planDay"] ?? null;
  return { item, meal, day: meal?.day ?? (head !== null && isIsoDate(head) ? head : null) };
}

export function parseMeal(raw: string): MealPlace | null {
  const at = raw.indexOf("|");
  const day = raw.slice(0, at);
  return at > 0 && isIsoDate(day) ? { day: day as IsoDate, slot: raw.slice(at + 1) } : null;
}

export const mealKey = (place: MealPlace): string => `${place.day}|${place.slot}`;

/** The elements the arrows move between, in reading order: the entries, and the add link of a meal that has none. */
export function stopsOf(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>("[data-plan-stop]"));
}

/** The stop one step away from where the focus is (`null` at the ends). Off any stop but inside a meal, the first stop of that meal. */
export function neighbour(root: ParentNode, from: EventTarget | null, step: 1 | -1): HTMLElement | null {
  if (!(from instanceof Element)) return null;
  const stops = stopsOf(root);
  const here = from.closest<HTMLElement>("[data-plan-stop]");
  if (here !== null) return stops[stops.indexOf(here) + step] ?? null;
  const meal = from.closest<HTMLElement>("[data-plan-meal]");
  return meal === null ? null : (stops.find((s) => meal.contains(s)) ?? null);
}

/** The stop that stands for an entry or, failing that, for a meal: where the focus goes after that entry or meal changed. */
export function stopFor(root: ParentNode, target: { readonly item?: string | undefined; readonly meal?: MealPlace | undefined }): HTMLElement | null {
  const stops = stopsOf(root);
  if (target.item !== undefined) {
    const hit = stops.find((s) => s.dataset["planItem"] === target.item);
    if (hit !== undefined) return hit;
  }
  if (target.meal !== undefined) {
    const key = mealKey(target.meal);
    return stops.find((s) => s.closest<HTMLElement>("[data-plan-meal]")?.dataset["planMeal"] === key) ?? null;
  }
  return null;
}
