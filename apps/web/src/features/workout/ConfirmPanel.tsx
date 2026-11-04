import { ActionBar, Button, Card } from "@sinew/ui";
import styles from "./Live.module.css";

export interface ConfirmPanelProps {
  readonly title: string;
  readonly body: string;
  readonly yes: string;
  readonly no: string;
  readonly onYes: () => void;
  readonly onNo: () => void;
}

/**
 * An explicit confirmation in the page, not a dialog that can cover the clock: the safe answer is the filled button and
 * has the focus, the destructive one is apart at the start (the order of every action bar), and Escape takes the safe way out.
 */
export function ConfirmPanel({ title, body, yes, no, onYes, onNo }: ConfirmPanelProps) {
  return (
    <Card level="container" role="group" aria-label={title} onKeyDown={(event) => event.key === "Escape" && onNo()}>
      <div className={styles["confirm"]}>
        <p className={styles["confirmTitle"]}>{title}</p>
        <p className={styles["detail"]}>{body}</p>
      </div>
      <ActionBar
        destructive={
          <Button variant="danger" onClick={onYes}>
            {yes}
          </Button>
        }
        primary={
          <Button autoFocus onClick={onNo}>
            {no}
          </Button>
        }
      />
    </Card>
  );
}
