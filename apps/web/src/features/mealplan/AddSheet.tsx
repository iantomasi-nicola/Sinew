import { type IsoDate } from "@sinew/domain";
import { ActionBar, Button, Disclosure, SegmentedControl, Sheet, DayStrip } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import { addRefs } from "./clipboard";
import type { Controls } from "./controls";
import { FreeFields, useFreeForm } from "./FreeForm";
import { refsOfPick } from "./library";
import { addItem, slotsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { RefPicker, type PickerState } from "./RefPicker";
import { SlotPick } from "./SlotPick";

/** Choose a food or a recipe and how much (the shared picker), then the day and the meal; one filled button says where it goes. */
export function AddSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const [mode, setMode] = useState<"food" | "treat">("food");
  const treat = useFreeForm();
  const [pick, setPick] = useState<PickerState>({ picked: null, ref: null, asIngredients: false });
  const [day, setDay] = useState<IsoDate>(place.date);
  const [slot, setSlot] = useState(place.slot ?? "lunch");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const slots = slotsOf(data.plan);
  const close = (): void => void navigate(controls.closeHref);
  const ready = mode === "treat" ? treat.ready : pick.picked !== null && (pick.ref !== null || (pick.picked.kind === "recipe" && pick.asIngredients));

  const add = async (): Promise<void> => {
    if (mode === "treat") {
      const free = treat.read();
      if (free === null) {
        setError(t("other.invalid"));
        return;
      }
      const label = free.label ?? t("treat.name");
      setSaving(true);
      const done = await controls.perform({ kind: "add", name: label }, (items) => addItem(items, { id: controls.newId(), day, slot, ref: { kind: "free", free: { ...free, protein: free.protein ?? null, carbs: free.carbs ?? null, fat: free.fat ?? null } } }), fill(t("add.done"), { name: label }));
      setSaving(false);
      if (done) close();
      else setError(t("add.need"));
      return;
    }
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
      if (done) close();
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
    if (done) close();
    else setError(t("add.need"));
  };

  return (
    <Sheet
      title={t("add.title")}
      subtitle={format.meal({ day, slot }, true)}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={t("add.title")}
          primary={
            <Button busy={saving} disabled={!ready} onClick={() => void add()}>
              {fill(t("add.buttonTo"), { slot: format.slot(slot) })}
            </Button>
          }
        />
      }
    >
      <div className={styles["stack"]}>
        <SegmentedControl
          layout="fill"
          label={t("add.mode")}
          value={mode}
          options={[
            { value: "food", label: t("other.modeFood") },
            { value: "treat", label: t("treat.mode") },
          ]}
          onChange={setMode}
        />
        {mode === "treat" ? (
          <>
            <p className={styles["muted"]}>{t("treat.hint")}</p>
            <FreeFields form={treat} format={format} presets />
          </>
        ) : (
          <>
            <RefPicker controls={controls} onChange={setPick} ingredientsChoice />
            {!ready && <p className={styles["muted"]}>{t("add.pickFirst")}</p>}
          </>
        )}
      </div>
      {/* The sheet's subtitle already says where it goes: day and meal open only to change it (or at once when no meal was tapped). */}
      <Disclosure title={t("add.change")} open={place.slot === null}>
        <div className={styles["stack"]}>
          <DayStrip format={format.dayStrip} label={t("add.day")} anchor={place.date} value={day} onChange={setDay} />
          <SlotPick format={format} label={t("add.meal")} slots={slots} value={slot} onChange={setSlot} />
        </div>
      </Disclosure>
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
