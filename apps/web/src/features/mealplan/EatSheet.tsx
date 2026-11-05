import { createQuantity, type PlanRef, type Quantity } from "@sinew/domain";
import { ActionBar, Button, Chip, Field, QuantityField } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import { CloseLink } from "./CloseLink";
import type { Controls } from "./controls";
import { buildDay } from "./mealplan";
import styles from "./MealPlan.module.css";

/**
 * «Mark as eaten» with an amount that is not the planned one (150 g instead of 200 g). The field starts at the planned amount, so
 * the usual case is one tap; what is written is what was really eaten, and the pantry goes down by that, not by the plan.
 */
export function EatSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t, fmt } = format;
  const { locale } = useLocale();
  const navigate = useNavigate();
  const line = buildDay(place.date, data, controls.targets).slots.flatMap((s) => s.lines).find((l) => l.item.id === place.item);
  const planned = line?.ref;
  const [quantity, setQuantity] = useState<Quantity | null>(null);
  const [chosen, setChosen] = useState<Quantity | null>(null);
  const [turn, setTurn] = useState(0);
  const [servings, setServings] = useState(planned?.kind === "recipe" ? String(planned.servings) : "1");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (line === undefined || planned === undefined) return <p className={styles["muted"]}>{t("item.missing")}</p>;
  if (line.eaten) return <p className={styles["muted"]}>{t("eatas.already")}</p>;
  const food = planned.kind === "food" ? data.foods.get(planned.foodId) : undefined;
  const name = line.name === "" ? t("mp.unknownFood") : line.name;

  const eat = async (): Promise<void> => {
    const count = Number(servings.replace(",", "."));
    let eaten: PlanRef | null = null;
    if (planned.kind === "food") eaten = { kind: "food", foodId: planned.foodId, quantity: quantity ?? planned.quantity };
    else if (Number.isFinite(count) && count > 0) eaten = { kind: "recipe", recipeId: planned.recipeId, servings: count };
    if (eaten === null) {
      setError(t("add.need"));
      return;
    }
    setSaving(true);
    const done = await controls.eatAs(line, eaten);
    setSaving(false);
    if (done) void navigate(controls.closeHref);
  };

  const half = (): void => {
    const base = quantity ?? (planned.kind === "food" ? planned.quantity : null);
    if (base === null) return;
    const made = createQuantity(base.amount / 2, base.unit);
    if (!made.ok) return;
    setChosen(made.value);
    setQuantity(made.value);
    setTurn((n) => n + 1);
  };

  return (
    <div className={styles["form"]} role="group" aria-label={fill(t("eatas.title"), { name })}>
      <h2 className={styles["formTitle"]}>{fill(t("eatas.title"), { name })}</h2>
      <p className={styles["muted"]}>{fill(t("eatas.planned"), { quantity: format.quantity(planned) })}</p>
      {planned.kind === "food" && food !== undefined && (
        <>
          <QuantityField
            key={`${line.item.id}:${turn}`}
            label={t("eatas.amount")}
            unitLabel={t("add.unit")}
            units={unitsFor(food)}
            unitName={(u) => fmt.unit(u)}
            messages={{ negative: t("q.negative"), notANumber: t("q.notANumber"), incompatible: t("q.incompatible") }}
            decimalSeparator={locale === "it" ? "," : "."}
            defaultValue={chosen ?? planned.quantity}
            onChange={(value) => setQuantity(value)}
          />
          <div className={styles["choices"]}>
            <Chip
              selected={false}
              onToggle={() => {
                setChosen(planned.quantity);
                setQuantity(planned.quantity);
                setTurn((n) => n + 1);
              }}
            >
              {t("eatas.asPlanned")}
            </Chip>
            <Chip selected={false} onToggle={half}>
              {t("eatas.half")}
            </Chip>
          </div>
        </>
      )}
      {planned.kind === "recipe" && <Field label={t("eatas.servings")} inputMode="decimal" autoComplete="off" value={servings} onChange={(event) => setServings(event.target.value)} />}
      <ActionBar tertiary={<CloseLink controls={controls} />} primary={<Button busy={saving} onClick={() => void eat()}>{t("eat.mark")}</Button>} />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
