import { buttonClassName, Disclosure } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Icu.module.css";
import { ICU_MESSAGES } from "./messages";

/** Settings › intervals.icu: a closed section that says what it is and opens the screen (the credentials are entered there, on their own URL). */
export function IcuSettingsLink() {
  const t = useCatalog(ICU_MESSAGES);
  return (
    <Disclosure title={t("icu.title")}>
      <div className={styles["stack"]}>
        <p className={styles["lead"]}>{t("icu.lead")}</p>
        <div className={styles["row"]}>
          <Link className={buttonClassName("tonal")} to="/intervals/connect">
            {t("icu.settings")}
          </Link>
          <Link className={buttonClassName("text")} to="/intervals">
            {t("icu.title")}
          </Link>
        </div>
      </div>
    </Disclosure>
  );
}
