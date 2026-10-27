import { Link } from "react-router";
import { useT } from "../i18n/LocaleProvider";
import styles from "./Page.module.css";

export function NotFound() {
  const t = useT();
  return (
    <>
      <h1 className={styles["title"]}>{t("notFound.title")}</h1>
      <Link to="/">{t("notFound.back")}</Link>
    </>
  );
}
