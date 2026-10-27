import { cx } from "../cx";
import styles from "./Skeleton.module.css";

export interface SkeletonProps {
  readonly width?: string;
  readonly height?: string;
  /** A round placeholder, for rings and avatars. */
  readonly circle?: boolean;
}

/** Placeholder for content that is loading; hidden from assistive technology. */
export function Skeleton({ width = "100%", height, circle = false }: SkeletonProps) {
  return <span className={cx(styles["skeleton"], circle && styles["circle"])} aria-hidden="true" style={{ width, ...(height !== undefined && { height }) }} />;
}
