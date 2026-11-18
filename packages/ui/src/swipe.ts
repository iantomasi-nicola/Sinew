/*
  The arithmetic of swiping a row away, apart from the screen so it can be tested: when a movement is a swipe (and not a scroll),
  how far the row follows the finger, and when letting go commits. Only a movement TOWARDS THE START of the line counts (to the left
  in a left-to-right language); the other way is not a swipe.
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

/** `dx` is the movement along the line (positive to the right); `rtl` flips it so «towards the start» is always the swipe. */
export function follow(dx: number, width: number, rtl: boolean): Follow {
  const pulled = Math.min(Math.max(0, rtl ? dx : -dx), width);
  const needed = Math.max(SWIPE_MIN, width * SWIPE_SHARE);
  const progress = Math.min(1, pulled / needed);
  const offset = pulled === 0 ? 0 : rtl ? pulled : -pulled;
  return { offset, progress, armed: progress >= 1 };
}
