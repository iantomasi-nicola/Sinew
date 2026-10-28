import { EmptyState, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import { Icon, type IconName } from "../icons/Icon";
import { HOME_MESSAGES, type HomeKey } from "./home-messages";
import styles from "./Home.module.css";

interface Tile {
  readonly to: string;
  readonly title: MessageKey;
  readonly body: HomeKey;
  readonly icon: IconName;
}

const GROUPS: readonly { readonly title: HomeKey; readonly tiles: readonly Tile[] }[] = [
  {
    title: "today.body",
    tiles: [
      { to: "/checkin", title: "nav.checkin", body: "today.checkin", icon: "body" },
      { to: "/progress", title: "nav.progress", body: "today.progress", icon: "trend" },
      { to: "/energy", title: "nav.energy", body: "today.energy", icon: "energy" },
    ],
  },
  {
    title: "today.food",
    tiles: [
      { to: "/foods", title: "nav.foods", body: "today.foods", icon: "food" },
      { to: "/recipes", title: "nav.recipes", body: "today.recipes", icon: "recipe" },
      { to: "/pantry", title: "nav.pantry", body: "today.pantry", icon: "pantry" },
    ],
  },
  { title: "today.shopping", tiles: [{ to: "/shopping", title: "nav.shopping", body: "today.list", icon: "cart" }] },
];

/** Today: a sober dashboard. The day's data arrives with the meal plan; until then every area is one tap away. */
export function Today() {
  const t = useCatalog(HOME_MESSAGES);
  const { t: shell, locale } = useLocale();
  const date = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  return (
    <>
      <PageHeader title={t("today.title")} subtitle={date} />
      <EmptyState title={t("today.diaryTitle")}>{t("today.diaryBody")}</EmptyState>
      <div className={styles["groups"]}>
        {GROUPS.map((group) => (
          <Section key={group.title} title={t(group.title)}>
            <List>
              {group.tiles.map((tile) => (
                <ListItem
                  key={tile.to}
                  leading={<Icon name={tile.icon} />}
                  title={<Link to={tile.to}>{shell(tile.title)}</Link>}
                  description={t(tile.body)}
                  action={
                    <span className={styles["chevron"]} aria-hidden="true">
                      <Icon name="forward" />
                    </span>
                  }
                />
              ))}
            </List>
          </Section>
        ))}
      </div>
    </>
  );
}
