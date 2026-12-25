import { createQuantity, type Food, type Quantity } from "@sinew/domain";
import { Chip } from "@sinew/ui";
import type { MealFormat } from "./format";
import type { MealPlanKey } from "./messages";
import styles from "./MealPlan.module.css";

const isPack = (q: Quantity | null, amount: number): boolean => q !== null && q.unit === "pack" && q.amount === amount;

/** A pack of 1 or ½: for a food that declares what a pack holds, the two amounts people plan most, one tap each. */
export function PackChips({ food, format, current, onPick }: { readonly food: Food; readonly format: MealFormat<MealPlanKey>; readonly current: Quantity | null; readonly onPick: (quantity: Quantity) => void }) {
  if (food.packSize === null) return null;
  const choose = (amount: number) => (): void => {
    const made = createQuantity(amount, "pack");
    if (made.ok) onPick(made.value);
  };
  return (
    <div className={styles["choices"]} role="group" aria-label={format.t("pack.label")}>
      <Chip selected={isPack(current, 1)} onToggle={choose(1)}>{format.t("pack.whole")}</Chip>
      <Chip selected={isPack(current, 0.5)} onToggle={choose(0.5)}>{format.t("pack.half")}</Chip>
    </div>
  );
}
