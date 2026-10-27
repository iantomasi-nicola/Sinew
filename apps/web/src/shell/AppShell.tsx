import { NavLink, Outlet } from "react-router";
import { useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import { Icon, type IconName } from "../icons/Icon";
import styles from "./AppShell.module.css";

interface NavItem {
  readonly to: string;
  readonly label: MessageKey;
  readonly icon: IconName;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "nav.today", icon: "today" },
  { to: "/style", label: "nav.styleGuide", icon: "style" },
  { to: "/settings", label: "nav.settings", icon: "settings" },
];

export function AppShell() {
  const t = useT();
  return (
    <div className={styles["shell"]}>
      <a className={styles["skip"]} href="#main">
        {t("skip")}
      </a>
      <nav className={styles["nav"]} aria-label={t("nav.label")}>
        <ul className={styles["list"]}>
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} end={item.to === "/"} className={styles["link"] ?? ""}>
                <Icon name={item.icon} />
                <span>{t(item.label)}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" className={styles["main"]} tabIndex={-1}>
        <div className={styles["content"]}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
