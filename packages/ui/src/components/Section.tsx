import { useId, type ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Section.module.css";

export interface SectionProps {
  /** A short label in small capitals: what the group is, not a sentence. */
  readonly title: string;
  /** A count or a short fact at the end of the title line (secondary tone). */
  readonly meta?: ReactNode;
  /** One text action at the end of the title line, in place of the meta. */
  readonly action?: ReactNode;
  /** One sentence under the title, when the group needs explaining. */
  readonly description?: ReactNode;
  /** No inline inset on the title line: for a section inside a panel or a sheet, whose content shares the same edge. */
  readonly flush?: boolean;
  readonly children: ReactNode;
}

/** A titled group of content. The title line is the same everywhere: label at the start, meta or action at the end. */
export function Section({ title, meta, action, description, flush = false, children }: SectionProps) {
  const id = useId();
  return (
    <section className={cx(styles["section"], flush && styles["flush"])} aria-labelledby={id}>
      <div className={styles["head"]}>
        <h2 id={id} className={styles["title"]}>
          {title}
        </h2>
        {action ?? (meta !== undefined && <span className={styles["meta"]}>{meta}</span>)}
      </div>
      {description !== undefined && <p className={styles["description"]}>{description}</p>}
      {children}
    </section>
  );
}
