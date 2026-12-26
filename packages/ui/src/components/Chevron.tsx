import { Glyph } from "./Glyph";
import styles from "./Chevron.module.css";

/** Says that a row opens a screen. It sits in the row's end slot (a list row's action, the end of a `QuietRow`), so every row ends on the same axis. */
export function Chevron() {
  return (
    <span className={styles["chevron"]} aria-hidden="true">
      <Glyph name="forward" />
    </span>
  );
}
