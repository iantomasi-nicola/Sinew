import { buttonClassName, Card } from "@sinew/ui";
import { Link } from "react-router";
import { AddSheet } from "./AddSheet";
import type { Controls } from "./controls";
import { DaySheet } from "./DaySheet";
import { ItemSheet } from "./ItemSheet";
import styles from "./MealPlan.module.css";
import { TargetsSheet } from "./TargetsSheet";
import type { TargetsRead } from "./targets";

/** The open sheet, chosen by the URL (`?sheet=`): Back closes it, and a reload brings it back. */
export function Sheet({ controls, targetsRead }: { readonly controls: Controls; readonly targetsRead: TargetsRead }) {
  const { place, format } = controls;
  if (place.sheet === null) return null;
  return (
    <Card level="container" className={styles["sheet"]}>
      <div className={styles["sheetClose"]}>
        <Link className={buttonClassName("text")} to={controls.closeHref}>
          {format.t("mp.close")}
        </Link>
      </div>
      {place.sheet === "add" && <AddSheet controls={controls} />}
      {place.sheet === "item" && <ItemSheet controls={controls} />}
      {place.sheet === "day" && <DaySheet controls={controls} />}
      {place.sheet === "targets" && <TargetsSheet controls={controls} read={targetsRead} />}
    </Card>
  );
}
