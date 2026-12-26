import { buttonClassName, Disclosure } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Ai.module.css";
import { AI_KEYS_PATH, USDA_KEY_PATH } from "./keys-paths";
import { AI_MESSAGES } from "./messages";

/** Settings › Service keys: a closed section that says what the keys are for and opens each key on its own screen. */
export function KeysSettingsLink() {
  const t = useCatalog(AI_MESSAGES);
  return (
    <Disclosure title={t("keys.group")}>
      <div className={styles["stack"]}>
        <p className={styles["note"]}>{t("keys.groupLead")}</p>
        <Link className={buttonClassName("tonal")} to={AI_KEYS_PATH}>
          {t("keys.openAi")}
        </Link>
        <Link className={buttonClassName("tonal")} to={USDA_KEY_PATH}>
          {t("keys.openUsda")}
        </Link>
      </div>
    </Disclosure>
  );
}
