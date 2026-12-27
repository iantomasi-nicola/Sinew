import { buttonClassName, Disclosure } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Icu.module.css";
import { ICU_MESSAGES } from "./messages";
import { SESSION_MESSAGES } from "./session-messages";
import { useToDecide } from "./useSessions";

/** Settings › intervals.icu: a closed section that says what it is and opens the screen (the credentials are entered there, on their own URL). */
export function IcuSettingsLink() {
  const t = useCatalog(ICU_MESSAGES);
  const s = useCatalog(SESSION_MESSAGES);
  const waiting = useToDecide();
  const count = waiting === null ? 0 : waiting.conflicts + waiting.gone;
  return (
    <Disclosure title={t("icu.title")} {...(count === 0 ? {} : { meta: s("ss.toDecide").replace("{count}", String(count)) })}>
      <div className={styles["stack"]}>
        <p className={styles["lead"]}>{t("icu.lead")}</p>
        <Link className={buttonClassName("tonal")} to="/intervals">
          {t("icu.open")}
        </Link>
      </div>
    </Disclosure>
  );
}
