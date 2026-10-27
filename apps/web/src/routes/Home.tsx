import { useT } from "../i18n/useT";
import styles from "./Home.module.css";

export function Home() {
  const t = useT();
  return (
    <main className={styles["page"]}>
      <h1 className={styles["title"]}>{t("home.title")}</h1>
      <p className={styles["tagline"]}>{t("home.tagline")}</p>
      <p className={styles["status"]}>{t("home.status")}</p>
    </main>
  );
}
