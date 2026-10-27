import { Link } from "react-router";
import { useT } from "../i18n/useT";
import styles from "./Home.module.css";

export function NotFound() {
  const t = useT();
  return (
    <main className={styles["page"]}>
      <h1 className={styles["title"]}>{t("notFound.title")}</h1>
      <Link to="/">{t("notFound.back")}</Link>
    </main>
  );
}
