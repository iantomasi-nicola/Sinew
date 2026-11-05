import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "../cx";
import styles from "./Button.module.css";

/**
 * The hierarchy of actions, the same on every screen:
 * - `filled`: the one primary action of a view (at most one per view);
 * - `tonal`: secondary actions;
 * - `text`: tertiary actions (cancel, show more);
 * - `danger`: actions that remove data, told apart by colour and word, never by a loud red block.
 */
export type ButtonVariant = "filled" | "tonal" | "text" | "danger";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  readonly variant?: ButtonVariant;
  /** Shows that an action is running: the button stays focusable but ignores clicks. */
  readonly busy?: boolean;
  /** A 20 px glyph before the words; it never replaces them. */
  readonly icon?: ReactNode;
  /** `submit` only inside a form whose submit event is the action. */
  readonly type?: "button" | "submit";
  /** To move the focus onto the button (React 19 hands `ref` to the component as a prop). */
  readonly ref?: Ref<HTMLButtonElement>;
}

/**
 * The classes of a button, for a link that navigates (a button must not navigate, a link must not act): the two look the same
 * and keep the same hierarchy.
 */
export function buttonClassName(variant: ButtonVariant = "filled"): string {
  return cx(styles["button"], styles[variant]);
}

export function Button({ variant = "filled", busy = false, icon, type = "button", className, onClick, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-busy={busy || undefined}
      className={cx(styles["button"], styles[variant], busy && styles["busy"], className)}
      onClick={busy ? undefined : onClick}
    >
      {icon !== undefined && (
        <span className={styles["icon"]} aria-hidden="true">
          {icon}
        </span>
      )}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "aria-label"> {
  /** The name read aloud and shown as a tooltip: an icon alone never explains itself. */
  readonly label: string;
  readonly variant?: "plain" | "tonal";
  readonly busy?: boolean;
  readonly children: ReactNode;
}

/** A square 44 px button with one glyph. */
export function IconButton({ label, variant = "plain", busy = false, className, onClick, children, ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type="button"
      aria-label={label}
      title={label}
      aria-busy={busy || undefined}
      className={cx(styles["iconButton"], styles[variant], busy && styles["busy"], className)}
      onClick={busy ? undefined : onClick}
    >
      <span className={styles["icon"]} aria-hidden="true">
        {children}
      </span>
    </button>
  );
}
