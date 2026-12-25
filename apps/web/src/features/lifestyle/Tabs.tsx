import { NavLink } from "react-router";
import type { LifestyleKey } from "./messages";
import styles from "./Lifestyle.module.css";

const TABS: readonly { readonly to: string; readonly label: LifestyleKey }[] = [
  { to: "/progress/journal", label: "ls.tab.journal" },
  { to: "/progress/wellbeing", label: "ls.tab.wellbeing" },
  { to: "/progress/soreness", label: "ls.tab.soreness" },
  { to: "/progress/recap", label: "ls.tab.recap" },
];

/** The three lifestyle screens, each its own address; the open one is marked with `aria-current`. */
export function LifestyleTabs({ t }: { readonly t: (key: LifestyleKey) => string }) {
  return (
    <nav aria-label={t("ls.tabs")}>
      <ul className={styles["tabs"]}>
        {TABS.map((tab) => (
          <li key={tab.to}>
            <NavLink to={tab.to} className={styles["tab"] ?? ""} replace>
              {t(tab.label)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
