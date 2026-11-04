import { buttonClassName } from "@sinew/ui";
import { Link } from "react-router";
import type { TrainingFormat } from "./format";
import styles from "./Training.module.css";

export type TrainingPage = "plan" | "log" | "records" | "race";

const PAGES: readonly { readonly id: TrainingPage; readonly to: string }[] = [
  { id: "plan", to: "/training" },
  { id: "log", to: "/training/log" },
  { id: "records", to: "/training/records" },
  { id: "race", to: "/training/race" },
];

/** The three pages of the training area as links under the title: the current one is marked, every one is a real URL. */
export function TrainingTabs({ current, format }: { readonly current: TrainingPage; readonly format: TrainingFormat }) {
  return (
    <nav className={styles["tabs"]} aria-label={format.t("tabs.label")}>
      {PAGES.map((page) => (
        <Link key={page.id} to={page.to} className={buttonClassName(page.id === current ? "tonal" : "text")} aria-current={page.id === current ? "page" : undefined}>
          {format.t(`tabs.${page.id}`)}
        </Link>
      ))}
    </nav>
  );
}
