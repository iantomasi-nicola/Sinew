import type { HTMLAttributes } from "react";
import { cx } from "../cx";
import styles from "./Card.module.css";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  readonly level?: "base" | "raised";
}

/** A tonal surface: hierarchy comes from tone, never from borders or shadows. */
export function Card({ level = "base", className, ...rest }: CardProps) {
  return <section {...rest} className={cx(styles["card"], level === "raised" && styles["raised"], className)} />;
}
