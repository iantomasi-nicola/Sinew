import { Icon } from "../../icons/Icon";
import styles from "./MealPlan.module.css";

/**
 * Ticks an entry as eaten with one tap. A check on a tonal square: on a phone it is the glyph alone (the name is its accessible name and
 * tooltip), from a tablet up the words «Segna mangiato» sit beside it. The state is exposed (`aria-pressed`), not only drawn.
 */
export function EatToggle({ eaten, label, onToggle, icon = "check", text = label }: { readonly eaten: boolean; readonly label: string; readonly onToggle: () => void; readonly icon?: "check" | "restore"; readonly text?: string }) {
  return (
    <button type="button" className={styles["eat"]} aria-pressed={eaten} aria-label={label} title={label} onClick={onToggle}>
      <Icon name={icon} />
      <span className={styles["eatText"]} aria-hidden="true">
        {text}
      </span>
    </button>
  );
}
