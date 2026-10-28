import { lazy, Suspense } from "react";
import { useNavigate } from "react-router";
import { Button, EmptyState } from "@sinew/ui";
import { useT } from "../i18n/LocaleProvider";
import styles from "./Page.module.css";

/** The update button and the service-worker registration load after the first paint. */
const UpdateControl = lazy(() => import("../pwa/UpdateControl"));

export function Today() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <>
      <div className={styles["titleRow"]}>
        <h1 className={styles["title"]}>{t("today.title")}</h1>
        <Suspense>
          <UpdateControl />
        </Suspense>
      </div>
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
