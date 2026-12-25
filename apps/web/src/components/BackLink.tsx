import { Link } from "react-router";
import { Icon } from "../icons/Icon";
import styles from "./BackLink.module.css";

/** The way up to the parent screen, above a page title: a quiet link with a chevron, the same on every detail screen. */
export function BackLink({ to, state, children }: { readonly to: string; readonly state?: unknown; readonly children: string }) {
  return (
    <Link to={to} {...(state === undefined ? {} : { state })} className={styles["back"] ?? ""}>
      <Icon name="back" />
      {children}
    </Link>
  );
}
