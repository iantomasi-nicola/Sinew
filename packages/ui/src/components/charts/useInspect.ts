import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import { nearestIndex, stepIndex } from "./geometry";

export interface Inspect {
  /** The value being read, or `null`. Always a valid index of the `positions` it was made with. */
  readonly index: number | null;
  /** Id of the line that says the value in words: the drawing points to it, and screen readers hear it change. */
  readonly readoutId: string;
  /** Spread on the `<svg>`: focusable, arrows and Home/End/Escape from the keyboard, touch, pen and mouse on the drawing. */
  readonly svgProps: {
    readonly tabIndex: 0;
    readonly "aria-describedby": string;
    readonly onKeyDown: (e: KeyboardEvent<SVGSVGElement>) => void;
    readonly onPointerDown: (e: PointerEvent<SVGSVGElement>) => void;
    readonly onPointerMove: (e: PointerEvent<SVGSVGElement>) => void;
  };
}

/**
 * Reading one value off a chart without a mouse: a tap or drag, the arrows of the keyboard, or the pointer passing over it all select the same
 * point, and the value is written in a line next to the drawing, never in a tooltip that only a hover could show.
 * `positions` are the x of each point in viewBox units (`width` wide), left to right.
 */
export function useInspect(positions: readonly number[], width: number): Inspect {
  const readoutId = useId();
  const [chosen, setChosen] = useState<number | null>(null);
  const index = chosen !== null && chosen < positions.length ? chosen : null;
  const at = (e: PointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const found = nearestIndex(positions, ((e.clientX - box.left) / box.width) * width);
    if (found !== null) setChosen(found);
  };
  return {
    index,
    readoutId,
    svgProps: {
      tabIndex: 0,
      "aria-describedby": readoutId,
      onKeyDown: (e) => {
        const next = stepIndex(index, positions.length, e.key);
        if (next === undefined) return;
        e.preventDefault();
        setChosen(next);
      },
      onPointerDown: at,
      // A mouse reads by passing over; a finger or pen only while it is down, so scrolling past a chart selects nothing.
      onPointerMove: (e) => {
        if (e.pointerType === "mouse" || e.buttons > 0) at(e);
      },
    },
  };
}
