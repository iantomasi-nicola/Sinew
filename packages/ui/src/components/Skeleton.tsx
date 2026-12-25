import { cx } from "../cx";
import styles from "./Skeleton.module.css";

export interface SkeletonProps {
  readonly width?: string;
  /** Defaults to a block as tall as a typical card (12rem), so that a screen waiting for its data leaves little to shift when it arrives. Pass a line height ("1rem") for a text line. */
  readonly height?: string;
  /** A round placeholder, for rings and avatars. */
  readonly circle?: boolean;
}

/** Placeholder for content that is loading; hidden from assistive technology. */
export function Skeleton({ width = "100%", height = "12rem", circle = false }: SkeletonProps) {
  return <span className={cx(styles["skeleton"], circle && styles["circle"])} aria-hidden="true" style={{ width, height }} />;
}
