import { buttonClassName, Disclosure } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { SCALE_MESSAGES } from "./messages";
import styles from "./Scale.module.css";

/** Settings › Scale: a closed section that says what it is and opens the screen (the key is entered there, on its own URL). */
export function ScaleSettingsLink() {
  const t = useCatalog(SCALE_MESSAGES);
  return (
    <Disclosure title={t("scale.title")}>
      <div className={styles["stack"]}>
        <p className={styles["lead"]}>{t("scale.settings.lead")}</p>
        <div className={styles["row"]}>
          <Link className={buttonClassName("tonal")} to="/settings/scale">
            {t("scale.settings.open")}
          </Link>
        </div>
      </div>
    </Disclosure>
  );
}
