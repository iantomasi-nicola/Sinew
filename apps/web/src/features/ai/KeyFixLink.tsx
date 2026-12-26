import { buttonClassName } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { AI_MESSAGES } from "./messages";

/** Under an error that the key can fix (refused or wrong): one link to the screen of that key. */
export function KeyFixLink({ to }: { readonly to: string }) {
  const t = useCatalog(AI_MESSAGES);
  return (
    <Link to={to} className={buttonClassName("text")}>
      {t("keys.fix")}
    </Link>
  );
}
