import type { DuplicateMatch } from "@sinew/domain";
import { Link } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import styles from "../Foods.module.css";
import { FOODS_MESSAGES } from "../messages";

/** Foods that may be the same as the one being created: only a list with the reasons, merging is never automatic. */
export function DuplicateList({ matches }: { readonly matches: readonly DuplicateMatch[] }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <div className={`${styles["notice"]} ${styles["warning"]}`} role="status">
      <div className={styles["noticeText"]}>
        <p className={styles["plain"]}>{t("duplicates.title")}</p>
        <ul className={styles["plainList"]}>
          {matches.map((match) => (
            <li key={match.food.id}>
              <Link to={`/foods/${match.food.id}`}>
                {match.food.name}
                {match.food.brand !== null && ` · ${match.food.brand}`}
              </Link>{" "}
              ({match.reasons.map((reason) => t(`duplicates.${reason}`)).join(", ")})
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
