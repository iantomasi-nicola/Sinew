import { createFreeIntake, createQuantity, type PlanRef, type Quantity } from "@sinew/domain";
import { ActionBar, Button, Chip, Facts, Field, QuantityField, Section, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { unitsFor } from "../pantry/units";
import type { Controls } from "./controls";
import { FreeFields, useFreeForm } from "./FreeForm";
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
  // An item already eaten starts from what was really eaten, and the sheet corrects it instead of marking it.
  const current = line?.eatenAs ?? planned;
  const [quantity, setQuantity] = useState<Quantity | null>(null);
  const [chosen, setChosen] = useState<Quantity | null>(null);
  const [turn, setTurn] = useState(0);
  const [servings, setServings] = useState(current?.kind === "recipe" ? String(current.servings) : "1");
  const treat = useFreeForm(current?.kind === "free" ? current.free : undefined);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const close = (): void => void navigate(controls.closeHref);

  if (line === undefined || planned === undefined) {
    return (
      <Sheet title={t("eatas.sheet")} closeLabel={t("mp.close")} onClose={close}>
        <p className={styles["muted"]}>{t("item.missing")}</p>
      </Sheet>
    );
  }
  const food = planned.kind === "food" ? data.foods.get(planned.foodId) : undefined;
  const name = format.entryName(line.name, planned);

  const eat = async (): Promise<void> => {
    const count = Number(servings.replace(",", "."));
    let eaten: PlanRef | null = null;
    if (planned.kind === "food") eaten = { kind: "food", foodId: planned.foodId, quantity: quantity ?? (current?.kind === "food" ? current.quantity : planned.quantity) };
    else if (planned.kind === "free") {
      const typed = treat.read();
      const made = typed === null ? null : createFreeIntake(typed);
      if (made?.ok === true) eaten = { kind: "free", free: made.value };
    }
    else if (Number.isFinite(count) && count > 0) eaten = { kind: "recipe", recipeId: planned.recipeId, servings: count };
    if (eaten === null) {
      setError(t("add.need"));
      return;
    }
    setSaving(true);
    const done = await (line.eaten ? controls.correctEaten(line, eaten) : controls.eatAs(line, eaten));
    setSaving(false);
    if (done) close();
  };

  const skip = async (): Promise<void> => {
    if (await controls.skipLine(line, !line.skipped)) close();
  };
  const choose = (next: Quantity): void => {
    setChosen(next);
    setQuantity(next);
    setTurn((n) => n + 1);
  };
  const half = (): void => {
    const base = quantity ?? (current?.kind === "food" ? current.quantity : null);
    if (base === null) return;
    const made = createQuantity(base.amount / 2, base.unit);
    if (made.ok) choose(made.value);
  };

  return (
    <Sheet
      title={name}
      subtitle={format.meal({ day: line.item.day, slot: line.item.slot }, true)}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={fill(t("eatas.title"), { name })}
          secondary={
            line.eaten ? undefined : (
              <Button variant="tonal" onClick={() => void skip()}>
                {t(line.skipped ? "skip.restore" : "skip.action")}
              </Button>
            )
          }
          primary={
            <Button busy={saving} onClick={() => void eat()}>
              {t(line.eaten ? "eatas.fix" : "eat.mark")}
            </Button>
          }
        />
      }
    >
      <Facts layout="grid" items={[{ label: t("eatas.plannedLabel"), value: format.quantity(planned) }]} />
      <Section title={t("eatas.section")} description={t(planned.kind === "free" ? "eatas.explainFree" : "eatas.explain")}>
        <div className={styles["stack"]}>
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
                defaultValue={chosen ?? (current?.kind === "food" ? current.quantity : planned.quantity)}
                onChange={(value) => setQuantity(value)}
              />
              <div className={styles["choices"]}>
                <Chip selected={false} onToggle={() => choose(planned.quantity)}>
                  {t("eatas.asPlanned")}
                </Chip>
                <Chip selected={false} onToggle={half}>
                  {t("eatas.half")}
                </Chip>
              </div>
            </>
          )}
          {planned.kind === "free" && <FreeFields form={treat} format={format} />}
          {planned.kind === "recipe" && <Field label={t("eatas.servings")} inputMode="decimal" autoComplete="off" value={servings} onChange={(event) => setServings(event.target.value)} />}
          {error !== null && (
            <p className={styles["error"]} role="alert">
              {error}
            </p>
          )}
        </div>
      </Section>
    </Sheet>
  );
}
