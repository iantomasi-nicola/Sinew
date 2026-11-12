import { buttonClassName, Card } from "@sinew/ui";
import { Link } from "react-router";
import type { Controls } from "./controls";
import styles from "./MealPlan.module.css";

/**
 * Without limits the screen cannot say how far the plan is from them: two short lines say what they are for, and the one gesture
 * (a text button on the title line) opens the sheet. Inside a panel (`nested`) it is not a panel of its own: a panel in a panel is
 * exactly the box-in-a-box the design avoids. Once the limits are set, the way back to them is a quiet link in the header.
 */
export function LimitsInvite({ controls, nested = false }: { readonly controls: Controls; readonly nested?: boolean }) {
  const { t } = controls.format;
  const content = (
    <>
      <div className={styles["inviteHead"]}>
        <h2 className={styles["inviteTitle"]}>{t("mp.limitsEmptyTitle")}</h2>
        <Link className={buttonClassName("text")} to={controls.href({ sheet: "targets" })}>
          {t("mp.setLimits")}
        </Link>
      </div>
      <p className={styles["muted"]}>{t("mp.limitsEmptyBody")}</p>
    </>
  );
  return nested ? <div className={styles["invite"]}>{content}</div> : <Card level="low" className={styles["invite"]}>{content}</Card>;
}
