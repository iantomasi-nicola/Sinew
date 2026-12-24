import { buttonClassName, Disclosure } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Gestures.module.css";
import { GESTURE_MESSAGES } from "./messages";

/** Settings › Gestures and shortcuts: a closed section that opens the page that lists them all. */
export function GesturesSettingsLink() {
  const t = useCatalog(GESTURE_MESSAGES);
  return (
    <Disclosure title={t("g.title")}>
      <p className={styles["note"]}>{t("g.settingsLead")}</p>
      <Link className={buttonClassName("tonal")} to="/settings/gestures">
        {t("g.open")}
      </Link>
    </Disclosure>
  );
}
