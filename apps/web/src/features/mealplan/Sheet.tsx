import { type NutritionTargetsLookup } from "@sinew/data";
import { Card } from "@sinew/ui";
import { AddSheet } from "./AddSheet";
import type { Controls } from "./controls";
import { FillSheet } from "./FillSheet";
import { DaySheet } from "./DaySheet";
import { EatSheet } from "./EatSheet";
import { OtherSheet } from "./OtherSheet";
import { ItemSheet } from "./ItemSheet";
import styles from "./MealPlan.module.css";
import { TargetsSheet } from "./TargetsSheet";

/** The open sheet, chosen by the URL (`?sheet=`): Back closes it, and a reload brings it back. */
export function Sheet({ controls, targetsRead }: { readonly controls: Controls; readonly targetsRead: NutritionTargetsLookup }) {
  const { place } = controls;
  if (place.sheet === null) return null;
  return (
    <Card level="container" className={styles["sheet"]}>
      {place.sheet === "add" && <AddSheet controls={controls} />}
      {place.sheet === "item" && <ItemSheet controls={controls} />}
      {place.sheet === "day" && <DaySheet controls={controls} />}
      {place.sheet === "other" && <OtherSheet controls={controls} />}
      {place.sheet === "eat" && <EatSheet controls={controls} />}
      {place.sheet === "fill" && <FillSheet controls={controls} />}
      {place.sheet === "targets" && <TargetsSheet controls={controls} read={targetsRead} />}
    </Card>
  );
}
