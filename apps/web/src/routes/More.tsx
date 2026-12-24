import { Chevron, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../i18n/catalog";
import { useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import { Icon, type IconName } from "../icons/Icon";
import { HOME_MESSAGES, type HomeKey } from "./home-messages";
import { GO_MESSAGES } from "./go-messages";

interface Row {
  readonly to: string;
  readonly title: MessageKey | "go.restore" | "more.importTitle" | "more.lifestyleTitle";
  readonly body: HomeKey;
  readonly icon: IconName;
}

/** The destinations grouped by what the person is doing: looking after their data, connecting a source, using a tool. */
const GROUPS: readonly { readonly title: HomeKey; readonly rows: readonly Row[] }[] = [
  {
    title: "more.groupData",
    rows: [
      { to: "/settings", title: "nav.settings", body: "more.settings", icon: "settings" },
      { to: "/account", title: "nav.account", body: "more.account", icon: "account" },
      { to: "/settings/restore", title: "go.restore", body: "more.restore", icon: "restore" },
      { to: "/import", title: "more.importTitle", body: "more.import", icon: "paste" },
    ],
  },
  { title: "more.groupSources", rows: [{ to: "/intervals", title: "nav.intervals", body: "more.intervals", icon: "trend" }] },
  {
    title: "more.groupTools",
    rows: [
      { to: "/progress/journal", title: "more.lifestyleTitle", body: "more.lifestyle", icon: "trend" },
      { to: "/style", title: "nav.styleGuide", body: "more.style", icon: "style" },
      { to: "/go", title: "nav.search", body: "more.search", icon: "search" },
    ],
  },
];

/** `/more` — the index of the «More» destination: every screen that is not a daily one, one tap away. */
export function More() {
  const t = useCatalog(HOME_MESSAGES);
  const shell = useT();
  const go = useCatalog(GO_MESSAGES);
  return (
    <>
      <PageHeader title={t("more.title")} subtitle={t("more.subtitle")} />
      {GROUPS.map((group) => (
        <Section key={group.title} title={t(group.title)}>
          <List label={t(group.title)}>
            {group.rows.map((row) => (
              <ListItem
                key={row.to}
                leading={<Icon name={row.icon} />}
                title={<Link to={row.to}>{row.title === "go.restore" ? go(row.title) : row.title === "more.importTitle" || row.title === "more.lifestyleTitle" ? t(row.title) : shell(row.title)}</Link>}
                description={t(row.body)}
                action={<Chevron />}
              />
            ))}
          </List>
        </Section>
      ))}
    </>
  );
}
