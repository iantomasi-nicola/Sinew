import { List, ListItem, PageHeader } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../i18n/catalog";
import { useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import { Icon, type IconName } from "../icons/Icon";
import { HOME_MESSAGES, type HomeKey } from "./home-messages";
import { GO_MESSAGES } from "./go-messages";
import styles from "./Home.module.css";

const ROWS: readonly { readonly to: string; readonly title: MessageKey | "go.restore"; readonly body: HomeKey; readonly icon: IconName }[] = [
  { to: "/settings", title: "nav.settings", body: "more.settings", icon: "settings" },
  { to: "/account", title: "nav.account", body: "more.account", icon: "account" },
  { to: "/settings/restore", title: "go.restore", body: "more.restore", icon: "restore" },
  { to: "/style", title: "nav.styleGuide", body: "more.style", icon: "style" },
  { to: "/go", title: "nav.search", body: "more.search", icon: "search" },
];

/** `/more` — the index of the «More» destination: every screen that is not a daily one, one tap away. */
export function More() {
  const t = useCatalog(HOME_MESSAGES);
  const shell = useT();
  const go = useCatalog(GO_MESSAGES);
  return (
    <>
      <PageHeader title={t("more.title")} subtitle={t("more.subtitle")} />
      <List>
        {ROWS.map((row) => (
          <ListItem
            key={row.to}
            leading={<Icon name={row.icon} />}
            title={<Link to={row.to}>{row.title === "go.restore" ? go(row.title) : shell(row.title)}</Link>}
            description={t(row.body)}
            action={
              <span className={styles["chevron"]} aria-hidden="true">
                <Icon name="forward" />
              </span>
            }
          />
        ))}
      </List>
    </>
  );
}
