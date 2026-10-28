import { Icon } from "../icons/Icon";
import styles from "./Chevron.module.css";

/** Says that a row opens a screen. It sits in the row's action slot, so every row ends at the same edge. */
export function Chevron() {
  return (
    <span className={styles["chevron"]} aria-hidden="true">
      <Icon name="forward" />
    </span>
  );
}
