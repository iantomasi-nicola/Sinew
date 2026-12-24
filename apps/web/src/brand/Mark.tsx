import { MARK_GRID, MARK_PATH, MARK_STROKE } from "./mark";
import styles from "./Mark.module.css";

/**
 * The Sinew mark. It is drawn with `currentColor` and takes the primary colour of the chosen palette; `size` picks one of three
 * steps (the bar, a panel, a screen's hero). Decorative by default: the word «Sinew» next to it names it.
 */
export function Mark({ size = "s" }: { readonly size?: "s" | "m" | "l" }) {
  return (
    <svg className={styles["mark"]} data-size={size} viewBox={`0 0 ${String(MARK_GRID)} ${String(MARK_GRID)}`} fill="none" stroke="currentColor" strokeWidth={MARK_STROKE} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={MARK_PATH} transform="translate(32 32) scale(1.2) translate(-32 -32)" />
    </svg>
  );
}
