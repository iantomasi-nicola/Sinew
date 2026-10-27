import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Chip.module.css";

export interface ChipProps {
  readonly selected: boolean;
  readonly onToggle: (selected: boolean) => void;
  readonly children: ReactNode;
}

/** A toggle: the selected state is exposed to assistive technology, not only drawn. */
export function Chip({ selected, onToggle, children }: ChipProps) {
  return (
    <button type="button" aria-pressed={selected} className={cx(styles["chip"], selected && styles["selected"])} onClick={() => onToggle(!selected)}>
      {children}
    </button>
  );
}
