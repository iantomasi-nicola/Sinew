import type { MealPlanKey } from "./messages";

/*
  The keyboard shortcuts of the Meal Plan on a computer. They all use Alt+Shift with a LETTER OR ARROW read from `event.code` (the
  physical key, so a Mac's Option does not turn the letter into another character and a different keyboard layout does not move them).
  Alt+Shift+letter is free in Chrome, Firefox and Edge for the letters used here (the browsers keep Alt+Shift for T, B, A, I and M on
  some systems, so those letters are not used), and a bare key would fire while reading or searching. One list serves the handler and
  the «Scorciatoie» sheet, so what is shown is what works.
*/

export type ShortcutId = "prev" | "next" | "today" | "view" | "templates" | "fill" | "library" | "limits" | "keys";

export interface Shortcut {
  readonly id: ShortcutId;
  /** `KeyboardEvent.code` of the key pressed together with Alt+Shift. */
  readonly code: string;
  /** The key as it is drawn in the list. */
  readonly keycap: string;
  readonly label: MealPlanKey;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { id: "prev", code: "ArrowLeft", keycap: "←", label: "kb.prev" },
  { id: "next", code: "ArrowRight", keycap: "→", label: "kb.next" },
  { id: "today", code: "KeyO", keycap: "O", label: "kb.today" },
  { id: "view", code: "KeyV", keycap: "V", label: "kb.view" },
  { id: "templates", code: "KeyD", keycap: "D", label: "kb.templates" },
  { id: "fill", code: "KeyR", keycap: "R", label: "kb.fill" },
  { id: "library", code: "KeyL", keycap: "L", label: "kb.library" },
  { id: "limits", code: "KeyU", keycap: "U", label: "kb.limits" },
  { id: "keys", code: "KeyK", keycap: "K", label: "kb.keys" },
];

export interface KeyLike {
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly code: string;
  readonly repeat: boolean;
}

/** Which shortcut a key press is, or `null`. Alt+Shift only (with no Ctrl or Cmd), and a held key does not repeat the action. */
export function shortcutOf(event: KeyLike): ShortcutId | null {
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.repeat) return null;
  return SHORTCUTS.find((s) => s.code === event.code)?.id ?? null;
}

/** True while the person is typing: a shortcut must never steal a letter from a field. */
export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}
