import { Chevron, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { Link } from "react-router";
import { optional } from "../shell/screen";
import { useCatalog, type Catalog } from "../i18n/catalog";
import { useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import { Icon, type IconName } from "../icons/Icon";
import { HOME_MESSAGES, type HomeKey } from "./home-messages";
import { GO_MESSAGES, type GoKey } from "./go-messages";

interface Row {
  readonly to: string;
  readonly title: MessageKey | GoKey | HomeKey;
  readonly body: HomeKey;
  readonly icon: IconName;
}

/** The destinations grouped by what the person is doing: looking into their food, looking after their data, connecting a source, using a tool. */
const GROUPS: readonly { readonly title: HomeKey; readonly rows: readonly Row[] }[] = [
  {
    title: "more.groupNutrition",
    rows: [
      { to: "/meals/spending", title: "more.spendingTitle", body: "more.spending", icon: "trend" },
      { to: "/meals/micros", title: "more.microsTitle", body: "more.micros", icon: "food" },
      { to: "/meals/fueling", title: "more.fuelingTitle", body: "more.fueling", icon: "energy" },
      { to: "/meals/optimize", title: "more.optimizeTitle", body: "more.optimize", icon: "sparkle" },
      { to: "/meals/supplements", title: "more.evidenceTitle", body: "more.evidence", icon: "supplement" },
      { to: "/meals/reminders", title: "more.remindersTitle", body: "more.reminders", icon: "restore" },
    ],
  },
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
      { to: "/assistant", title: "more.assistantTitle", body: "more.assistant", icon: "sparkle" },
      { to: "/progress/journal", title: "more.lifestyleTitle", body: "more.lifestyle", icon: "trend" },
      { to: "/style", title: "nav.styleGuide", body: "more.style", icon: "style" },
      { to: "/go", title: "nav.search", body: "more.search", icon: "search" },
    ],
  },
];

/** The same update control as the top bar, here for when large text hides the bar's one (SNW-5900). */
const UpdateControl = optional(() => import("../pwa/UpdateControl").then((m) => ({ default: m.UpdatePageControl })));

const isKey = <K extends string>(catalog: Catalog<K>, key: string): key is K => key in catalog.it;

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
                title={<Link to={row.to}>{isKey(HOME_MESSAGES, row.title) ? t(row.title) : isKey(GO_MESSAGES, row.title) ? go(row.title) : shell(row.title as MessageKey)}</Link>}
                description={t(row.body)}
                action={<Chevron />}
              />
            ))}
          </List>
        </Section>
      ))}
      <Section title={t("more.groupApp")}>
        <List label={t("more.groupApp")}>
          <ListItem leading={<Icon name="refresh" />} title={t("more.updatesTitle")} description={t("more.updates")} action={<UpdateControl />} />
        </List>
      </Section>
    </>
  );
}
