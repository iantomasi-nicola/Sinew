import { useNavigate } from "react-router";
import { Button, EmptyState } from "@sinew/ui";
import { useT } from "../i18n/LocaleProvider";
import styles from "./Page.module.css";

export function Today() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <>
      <h1 className={styles["title"]}>{t("today.title")}</h1>
      <EmptyState
        title={t("today.emptyTitle")}
        action={
          <Button variant="tonal" onClick={() => void navigate("/style")}>
            {t("today.openStyle")}
          </Button>
        }
      >
        {t("today.emptyBody")}
      </EmptyState>
    </>
  );
}
