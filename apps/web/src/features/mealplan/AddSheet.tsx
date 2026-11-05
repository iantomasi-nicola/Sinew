import { isIsoDate, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, Field } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { addRefs } from "./clipboard";
import { refsOfPick } from "./library";
import { addItem, slotsOf } from "./mealplan";
import { RefPicker, type PickerState } from "./RefPicker";
import styles from "./MealPlan.module.css";
import { CloseLink } from "./CloseLink";

/** Choose a food or a recipe and how much (the shared picker), and add it to a meal of the day. */
export function AddSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const [pick, setPick] = useState<PickerState>({ picked: null, ref: null, asIngredients: false });
  const [day, setDay] = useState<IsoDate>(place.date);
  const [slot, setSlot] = useState(place.slot ?? "lunch");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const slots = slotsOf(data.plan);

  const add = async (): Promise<void> => {
    const { picked, ref, asIngredients } = pick;
    if (picked?.kind === "recipe" && asIngredients) {
      const refs = refsOfPick({ kind: "recipe", id: picked.recipe.id }, data);
      if (!refs.ok) {
        setError(t("add.need"));
        return;
      }
      const label = picked.recipe.name;
      const ids = refs.value.map(() => controls.newId());
      setSaving(true);
      const done = await controls.perform({ kind: "add", name: label }, (items) => addRefs(items, refs.value, { day, slot }, ids), fill(t("add.done"), { name: label }));
      setSaving(false);
      if (done) void navigate(controls.closeHref);
      else setError(t("add.need"));
      return;
    }
    if (picked === null || ref === null) {
      setError(t("add.need"));
      return;
    }
    const label = picked.kind === "food" ? picked.food.name : picked.recipe.name;
    setSaving(true);
    const done = await controls.perform({ kind: "add", name: label }, (items) => addItem(items, { id: controls.newId(), day, slot, ref }), fill(t("add.done"), { name: label }));
    setSaving(false);
    if (done) void navigate(controls.closeHref);
    else setError(t("add.need"));
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("add.title")}>
      <h2 className={styles["formTitle"]}>
        {t("add.title")} · {format.dayLabel(day)}
      </h2>
      <RefPicker controls={controls} onChange={setPick} ingredientsChoice />
      <Field label={t("add.day")} type="date" value={day} onChange={(event) => { if (isIsoDate(event.target.value)) setDay(event.target.value); }} />
      <label className={styles["selectRow"]}>
        {t("add.meal")}
        <select className={styles["select"]} value={slot} onChange={(event) => setSlot(event.target.value)}>
          {(slots.includes(slot) ? slots : [...slots, slot]).map((s) => (
            <option key={s} value={s}>
              {format.slot(s)}
            </option>
          ))}
        </select>
      </label>
      <ActionBar tertiary={<CloseLink controls={controls} />} primary={<Button busy={saving} onClick={() => void add()}>{t("add.button")}</Button>} />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

