/*
  The arithmetic of swiping a row away, apart from the screen so it can be tested: when a movement is a swipe (and not a scroll),
  how far the row follows the finger, and when letting go commits. A row swipes TOWARDS THE START of the line (to the left in a
  left-to-right language) and, when it offers a second action, TOWARDS THE END too; a direction the row does not offer is not a swipe.
*/

/** The distance (CSS px) the finger must travel before it is decided whether this is a swipe or a scroll. */
export const SWIPE_DECIDE = 10;
/** The least distance (CSS px) that commits a swipe, however narrow the row is; a wide row needs `SWIPE_SHARE` of its width. */
export const SWIPE_MIN = 72;
export const SWIPE_SHARE = 0.35;

export type Axis = "swipe" | "scroll" | "undecided";

/** Horizontal or vertical: nothing is decided until the finger moved `SWIPE_DECIDE`; after that the larger axis wins. */
export function axisOf(dx: number, dy: number): Axis {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_DECIDE) return "undecided";
  return Math.abs(dx) > Math.abs(dy) ? "swipe" : "scroll";
}

export interface Follow {
  /** How far the row is moved (CSS px; zero, or towards the start). */
  readonly offset: number;
  /** 0..1: how close the movement is to committing (drives the strength of what the row reveals). */
  readonly progress: number;
  /** Letting go now commits. */
  readonly armed: boolean;
}

export type Direction = "start" | "end";

/** Which way a movement along the line goes, for a row that reads left to right (`rtl` false) or right to left; only asked once the finger has moved (`axisOf`). */
export function directionOf(dx: number, rtl: boolean): Direction {
  return dx < 0 !== rtl ? "start" : "end";
}

/** `dx` is the movement along the line (positive to the right); `rtl` flips it so «start» and «end» follow the reading direction. */
export function follow(dx: number, width: number, rtl: boolean, direction: Direction = "start"): Follow {
  // The sign of a movement TOWARDS `direction`: left for «start» in a left-to-right line, right for «end», and the other way round in a right-to-left one.
  const sign = (direction === "start") !== rtl ? -1 : 1;
  const pulled = Math.min(Math.max(0, sign * dx), width);
  const progress = Math.min(1, pulled / Math.max(SWIPE_MIN, width * SWIPE_SHARE));
  return { offset: pulled === 0 ? 0 : sign * pulled, progress, armed: progress >= 1 };
}
