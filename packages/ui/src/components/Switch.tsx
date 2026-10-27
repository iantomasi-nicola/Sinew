import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Switch.module.css";

export interface SwitchProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly children: ReactNode;
  readonly disabled?: boolean;
}

export function Switch({ checked, onChange, children, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={cx(styles["row"], checked && styles["on"])}
      onClick={() => onChange(!checked)}
    >
      <span>{children}</span>
      <span className={styles["track"]} aria-hidden="true">
        <span className={styles["thumb"]} />
      </span>
    </button>
  );
}
