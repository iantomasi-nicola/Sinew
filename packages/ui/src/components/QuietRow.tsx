import type { ReactNode } from "react";
import { Chevron } from "./Chevron";
import styles from "./QuietRow.module.css";

export interface QuietRowProps {
  /** One link (or button) whose words say where it goes: it fills the row, so the whole row is the 44 px target. */
  readonly children: ReactNode;
}

/**
 * A secondary gesture of a panel («Set the limits», «I ate something else»): one line in the secondary tone with a chevron at
 * the end, so it reads as a way in and never as a figure or a button. The primary action of a screen is never a `QuietRow`.
 */
export function QuietRow({ children }: QuietRowProps) {
  return (
    <div className={styles["row"]}>
      {children}
      <Chevron />
    </div>
  );
}
