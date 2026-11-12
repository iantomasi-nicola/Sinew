import { Button, buttonClassName, ErrorState, PageHeader } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../i18n/catalog";
import { ROUTE_MESSAGES } from "./route-messages";

/** What a screen shows when it could not open (its chunk did not download, or it failed while drawing): inside the shell, with a way forward. */
export function ErrorBoundary() {
  const t = useCatalog(ROUTE_MESSAGES);
  return (
    <>
      <PageHeader title={t("failed.title")} />
      <ErrorState
        title={t("failed.body")}
        action={
          <>
            <Button onClick={() => window.location.reload()}>{t("failed.retry")}</Button>
            <Link className={buttonClassName("tonal")} to="/">
              {t("failed.home")}
            </Link>
          </>
        }
      >
        {t("failed.body")}
      </ErrorState>
    </>
  );
}
