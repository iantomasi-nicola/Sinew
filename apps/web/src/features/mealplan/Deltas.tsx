import { VisuallyHidden } from "@sinew/ui";
import type { DayModel } from "./mealplan";
import { deltaList } from "./mealplan";
import type { MealFormat } from "./format";
import styles from "./MealPlan.module.css";

/**
 * How far the plan is from the person's limits, as NUMBERS with words: «+230 kcal» and «sopra», never only a colour. A mark
 * (▲ ▼ ✓ ?) is drawn for sighted readers and the word is read aloud; a nutrient with too little data says «dato mancante», never «ok».
 */
export function Deltas({ model, format, compact = false }: { readonly model: DayModel; readonly format: MealFormat; readonly compact?: boolean }) {
  const list = deltaList(model);
  if (list.length === 0) return null;
  return (
    <ul className={styles["deltas"]} aria-label={format.t("mp.gap")}>
      {list.map(({ key, delta }) => {
        const mark = delta.status === "over" ? "▲" : delta.status === "under" ? "▼" : delta.status === "ok" ? "✓" : "?";
        return (
          <li key={key} className={styles["delta"]} data-status={delta.status} data-key={key}>
            <span aria-hidden="true" className={styles["mark"]}>
              {mark}
            </span>
            <span className={styles["deltaName"]}>{compact ? format.t(`n.short.${key}`) : format.t(`n.${key}`)}</span>
            {delta.status === "unknown" ? (
              <span className={styles["deltaValue"]}>{format.deltaWord(delta)}</span>
            ) : delta.status === "ok" ? (
              <span className={styles["deltaValue"]}>{format.deltaWord(delta)}</span>
            ) : (
              <>
                <span className={styles["deltaValue"]}>{format.signed(key, delta.amount ?? 0)}</span>
                {compact ? <VisuallyHidden>{format.deltaWord(delta)}</VisuallyHidden> : <span className={styles["deltaWord"]}>{format.deltaWord(delta)}</span>}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
