import type { ButtonHTMLAttributes } from "react";
import { cx } from "../cx";
import styles from "./Button.module.css";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  readonly variant?: "filled" | "tonal" | "text";
  /** Shows that an action is running: the button stays focusable but ignores clicks. */
  readonly busy?: boolean;
}

export function Button({ variant = "filled", busy = false, className, onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      aria-busy={busy || undefined}
      className={cx(styles["button"], styles[variant], busy && styles["busy"], className)}
      onClick={busy ? undefined : onClick}
    >
      {children}
    </button>
  );
}
