import type { HTMLAttributes } from "react";
import { cx } from "../cx";
import styles from "./Card.module.css";

/**
 * Tonal levels, from the page up: the page is `lowest`; content panels are `low`; anything nested in a panel
 * (an option, a method) is `container`; `plain` is no panel at all, for a screen that separates by space alone; controls sit on `high` and `highest`. Hierarchy comes from tone, never borders.
 */
export type CardLevel = "plain" | "low" | "container" | "high";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  readonly level?: CardLevel;
}

/** A tonal panel. */
export function Card({ level = "low", className, ...rest }: CardProps) {
  return <section {...rest} className={cx(styles["card"], styles[level], className)} />;
}
