import { createContext, useContext, type ReactNode } from "react";
import { cx } from "../cx";
import { Button } from "./Button";
import styles from "./StateMessage.module.css";

export interface StateMessageProps {
  readonly title: string;
  readonly children?: ReactNode;
  /** What the user can do next, usually a Button. */
  readonly action?: ReactNode;
}

export interface ErrorStateProps extends StateMessageProps {
  /** A failed read that reading again can fix: shows «Retry» when a RetryProvider is around (the shell). Not for a refusal, a validation or an AI answer. */
  readonly retry?: boolean;
}

/** Nothing to show yet: a quiet panel that says why and what to do. */
export function EmptyState({ title, children, action }: StateMessageProps) {
  return (
    <div className={styles["state"]}>
      <h2 className={styles["title"]}>{title}</h2>
      {children !== undefined && <p className={styles["body"]}>{children}</p>}
      {action !== undefined && <div className={styles["action"]}>{action}</div>}
    </div>
  );
}

export interface Retry {
  readonly label: string;
  readonly onRetry: () => void;
}

const RetryContext = createContext<Retry | null>(null);

/** Where a failed read can be tried again (the shell remounts the screen): every ErrorState inside gets the button without being told. */
export const RetryProvider = RetryContext.Provider;

/** Something failed: announced right away, with a way forward (its own `action`, else «Retry» from the surrounding RetryProvider when `retry` says reading again can help). The mark and the title carry the error colour, not the panel. */
export function ErrorState({ title, children, action, retry: canRetry = false }: ErrorStateProps) {
  const retry = useContext(RetryContext);
  const next = action !== undefined ? action : !canRetry || retry === null ? null : <Button variant="tonal" onClick={retry.onRetry}>{retry.label}</Button>;
  return (
    <div className={cx(styles["state"], styles["error"])} role="alert">
      <h2 className={styles["title"]}>
        <span className={styles["mark"]} aria-hidden="true">
          !
        </span>
        {title}
      </h2>
      {children !== undefined && <p className={styles["body"]}>{children}</p>}
      {next !== null && <div className={styles["action"]}>{next}</div>}
    </div>
  );
}
