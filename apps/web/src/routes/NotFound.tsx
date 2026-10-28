import { ActionBar, Button, PageHeader } from "@sinew/ui";
import { useNavigate } from "react-router";
import { useT } from "../i18n/LocaleProvider";

export function NotFound() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader title={t("notFound.title")} />
      <ActionBar
        secondary={
          <Button variant="tonal" onClick={() => void navigate("/")}>
            {t("notFound.back")}
          </Button>
        }
      />
    </>
  );
}
