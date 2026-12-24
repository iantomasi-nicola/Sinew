import styles from "./Chevron.module.css";

/** Says that a row opens a screen. It sits in the row's end slot (a list row's action, the end of a `QuietRow`), so every row ends on the same axis. */
export function Chevron() {
  return (
    <span className={styles["chevron"]} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <path d="m9.5 6 6 6-6 6" />
      </svg>
    </span>
  );
}
