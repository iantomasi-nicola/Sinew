import type { ReactNode } from "react";
import { cx } from "../cx";
import { Glyph } from "./Glyph";
import styles from "./Disclosure.module.css";

export interface DisclosureProps {
  readonly title: string;
  /** A count or a short fact at the end of the row, before the chevron. */
  readonly meta?: ReactNode;
  /** Starts open, for a section that already holds something the person entered. Later changes of the prop open it; the person can always close it. */
  readonly open?: boolean;
  /** Inside a panel that already has a surface and a margin: no surface or side padding of its own, so the title lines up with the panel's content. */
  readonly flush?: boolean;
  readonly children: ReactNode;
}

/** A section that starts closed: secondary detail stays out of the way until asked for. */
export function Disclosure({ title, meta, open, flush = false, children }: DisclosureProps) {
  return (
    <details className={cx(styles["section"], flush && styles["flush"])} open={open}>
      {/* The title is the summary's own text, so the summary is found and named by it alone. */}
      <summary className={styles["summary"]}>
        {title}
        {meta !== undefined && <span className={styles["meta"]}>{meta}</span>}
        <Glyph name="forward" className={styles["chevron"]} />
      </summary>
      <div className={styles["body"]}>{children}</div>
    </details>
  );
}
