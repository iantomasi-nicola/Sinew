import { Link } from "react-router";
import { Icon, type IconName } from "../../icons/Icon";
import styles from "./MealPlan.module.css";

/**
 * A link that is only a glyph: the add «+» of a meal and the «⋯» of a day. It is a real link (a real URL, keyboard, touch target
 * of 44 px) with its name as tooltip and accessible name. With `reveal` it stays hidden until the surrounding day or meal is hovered
 * or holds the focus (only on a pointer that can hover; on touch it is always there), but it is always in the tab order.
 */
export function QuietLink({ to, label, icon, reveal = false }: { readonly to: string; readonly label: string; readonly icon: IconName; readonly reveal?: boolean }) {
  return (
    <Link className={styles["iconLink"]} data-reveal={reveal || undefined} to={to} aria-label={label} title={label}>
      <Icon name={icon} />
    </Link>
  );
}
