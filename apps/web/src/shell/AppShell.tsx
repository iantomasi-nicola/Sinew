import { lazy, Suspense, useEffect, type ComponentType } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import { Icon, type IconName } from "../icons/Icon";
import styles from "./AppShell.module.css";

interface NavItem {
  readonly to: string;
  readonly label: MessageKey;
  readonly icon: IconName;
}

/**
 * The «data safe» indicator loads right after the first paint, in the space the shell already keeps for it. If its chunk
 * cannot be fetched (the network dropped in that moment) the shell goes on without it instead of showing an error screen.
 */
const SyncIndicator = lazy(() =>
  import("./SyncIndicator").then(
    (m) => ({ default: m.SyncIndicator }),
    (): { default: ComponentType } => ({ default: () => null }),
  ),
);

export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/", label: "nav.today", icon: "today" },
  { to: "/style", label: "nav.styleGuide", icon: "style" },
  { to: "/go", label: "nav.search", icon: "search" },
  { to: "/settings", label: "nav.settings", icon: "settings" },
];

export function AppShell() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  /** Ctrl/Cmd+K opens the search-and-go screen from anywhere. */
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && pathname !== "/go") {
        event.preventDefault();
        void navigate("/go");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, pathname]);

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
          <div className={styles["status"]}>
            <Suspense fallback={null}>
              <SyncIndicator />
            </Suspense>
          </div>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
