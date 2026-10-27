import styles from "./Skeleton.module.css";

/** Placeholder for content that is loading; hidden from assistive technology. */
export function Skeleton({ width = "100%" }: { readonly width?: string }) {
  return <span className={styles["skeleton"]} aria-hidden="true" style={{ width }} />;
}
