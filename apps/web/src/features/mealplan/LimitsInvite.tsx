import { buttonClassName, Card } from "@sinew/ui";
import { Link } from "react-router";
import type { Controls } from "./controls";
import styles from "./MealPlan.module.css";

/**
 * Without limits the screen cannot say how far the plan is from them: a short panel says what they are for and has one button to
 * set them. Once they are set, the way back to them is a quiet link in the toolbar, not a panel that keeps asking.
 */
export function LimitsInvite({ controls, nested = false }: { readonly controls: Controls; readonly nested?: boolean }) {
  const { t } = controls.format;
  return (
    <Card level={nested ? "container" : "low"} className={styles["invite"]}>
      <h2 className={styles["inviteTitle"]}>{t("mp.limitsEmptyTitle")}</h2>
      <p className={styles["muted"]}>{t("mp.limitsEmptyBody")}</p>
      <Link className={buttonClassName("tonal")} to={controls.href({ sheet: "targets" })}>
        {t("mp.setLimits")}
      </Link>
    </Card>
  );
}
