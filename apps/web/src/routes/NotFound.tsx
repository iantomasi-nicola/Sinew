import { buttonClassName, EmptyState, PageHeader } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../i18n/catalog";
import { Mark } from "../brand/Mark";
import styles from "./Page.module.css";
import { ROUTE_MESSAGES } from "./route-messages";

/** An address that does not exist: said in words, with the way back. The title is the page's; the panel explains. */
export function NotFound() {
  const t = useCatalog(ROUTE_MESSAGES);
  return (
    <>
      <PageHeader title={t("notFound.title")} />
      <div className={styles["hero"]}>
        <Mark size="l" />
      </div>
      <EmptyState
        title={t("notFound.what")}
        action={
          <Link className={buttonClassName("tonal")} to="/">
            {t("notFound.back")}
          </Link>
        }
      >
        {t("notFound.body")}
      </EmptyState>
    </>
  );
}
