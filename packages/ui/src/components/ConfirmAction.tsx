import { useEffect, useRef, useState } from "react";
import { Button } from "./Button";
import styles from "./ConfirmAction.module.css";

export interface ConfirmActionProps {
  /** The first button («Delete»). */
  readonly label: string;
  /** The question that replaces it («Delete “Long run”?»). */
  readonly prompt: string;
  /** The word that does it («Delete»). */
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly disabled?: boolean;
}

/**
 * A destructive action in two steps, in the same place: the button turns into the question with «Cancel» and the action.
 * The focus lands on Cancel (the safe answer) and goes back to the first button when it is chosen. It is for actions that
 * remove data; every such action is also undoable afterwards.
 */
export function ConfirmAction({ label, prompt, confirmLabel, cancelLabel, onConfirm, disabled = false }: ConfirmActionProps) {
  const [asking, setAsking] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (asking) cancel.current?.focus();
    else if (moved.current) first.current?.focus();
    moved.current = true;
  }, [asking]);

  if (!asking) {
    return (
      <Button ref={first} variant="danger" className={styles["first"]} disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </Button>
    );
  }
  return (
    <div className={styles["ask"]} role="group" aria-label={prompt}>
      <p className={styles["prompt"]}>{prompt}</p>
      <div className={styles["buttons"]}>
        <Button ref={cancel} variant="text" onClick={() => setAsking(false)}>
          {cancelLabel}
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}
