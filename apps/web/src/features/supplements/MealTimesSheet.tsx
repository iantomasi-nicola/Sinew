import type { DataContext } from "@sinew/data";
import { createMealTimes, type MealTimes } from "@sinew/domain";
import { ActionBar, Button, Sheet, TimeField } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../checkin/format";
import { resetMealTimes, saveMealTimes } from "./actions";
import { SUPPLEMENT_MESSAGES } from "./messages";
import styles from "./Supplements.module.css";

const MEALS = ["b", "l", "d", "bed"] as const;

interface Props {
  readonly ctx: DataContext;
  readonly times: MealTimes;
  /** True when the times are the person's own: only then there is something to go back from. */
  readonly own: boolean;
  readonly onClose: () => void;
  readonly onDone: (text: string) => void;
}

/** The person's usual times of the day in a sheet (its own address, so Back closes it): four clock times that run in order. */
export function MealTimesSheet({ ctx, times, own, onClose, onDone }: Props) {
  const t = useCatalog(SUPPLEMENT_MESSAGES);
  const [values, setValues] = useState<Record<(typeof MEALS)[number], string>>({ ...times });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (): Promise<void> => {
    const made = createMealTimes(values);
    if (!made.ok) {
      setError(made.error === "out-of-order" ? t("sup.meals.order") : t("sup.meals.invalid"));
      return;
    }
    setSaving(true);
    const written = await saveMealTimes(ctx, made.value);
    setSaving(false);
    if (!written.ok) {
      setError(fill(t("sup.failedWrite"), { reason: written.error }));
      return;
    }
    onDone(t("sup.meals.saved"));
    onClose();
  };

  const reset = async (): Promise<void> => {
    const removed = await resetMealTimes(ctx);
    if (!removed.ok) {
      setError(fill(t("sup.failedWrite"), { reason: removed.error }));
      return;
    }
    onDone(t("sup.meals.resetDone"));
    onClose();
  };

  return (
    <Sheet
      title={t("sup.meals.title")}
      subtitle={t("sup.meals.lead")}
      closeLabel={t("sup.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t("sup.meals.title")}
          primary={
            <Button busy={saving} onClick={() => void save()}>
              {t("sup.meals.save")}
            </Button>
          }
        />
      }
    >
      <form
        className={styles["form"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {MEALS.map((meal) => (
          <TimeField
            key={meal}
            label={t(`sup.meals.${meal}`)}
            name={meal}
            invalid={t("sup.meals.invalid")}
            value={values[meal]}
            onChange={(clock) => {
              setValues((current) => ({ ...current, [meal]: clock }));
              setError(null);
            }}
          />
        ))}
        {error !== null && (
          <p className={styles["error"]} role="alert">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
      {own && (
        <div className={styles["danger"]}>
          <Button variant="text" onClick={() => void reset()}>
            {t("sup.meals.reset")}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
