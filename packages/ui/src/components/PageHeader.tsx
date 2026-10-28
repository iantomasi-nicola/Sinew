import type { ReactNode } from "react";
import styles from "./PageHeader.module.css";

export interface PageHeaderProps {
  readonly title: string;
  /** One sentence on what the screen is for. */
  readonly subtitle?: ReactNode;
  /** The way up to the parent screen (a link), above the title. */
  readonly back?: ReactNode;
  /** At most one compact action, always at the end of the title row. */
  readonly action?: ReactNode;
}

/** The top of every screen: same place, same size, same order (up link, title, subtitle, action). */
export function PageHeader({ title, subtitle, back, action }: PageHeaderProps) {
  return (
    <header className={styles["header"]}>
      {back !== undefined && <div className={styles["back"]}>{back}</div>}
      <div className={styles["row"]}>
        <div className={styles["text"]}>
          <h1 className={styles["title"]}>{title}</h1>
          {subtitle !== undefined && <p className={styles["subtitle"]}>{subtitle}</p>}
        </div>
        {action !== undefined && <div className={styles["action"]}>{action}</div>}
      </div>
    </header>
  );
}
