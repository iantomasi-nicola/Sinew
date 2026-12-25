import { type IsoDate } from "@sinew/domain";
import { ActionBar, Button, Disclosure, SegmentedControl, Sheet, DayStrip } from "@sinew/ui";
import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { FreeFields, useFreeForm } from "./FreeForm";
import { slotsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { RefPicker, type PickerState } from "./RefPicker";
import { SlotPick } from "./SlotPick";

type Mode = "food" | "free";

/**
 * «I ate something else»: what was eaten outside the plan, so the day's energy is true. Either a food or a recipe with an amount
 * (it also leaves the pantry), or free energy (a treat, a meal out) with the macros the person knows: the ones left empty stay
 * unknown, not zero. One atomic write, with an undo from the confirmation.
 */
export function OtherSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("food");
  const [pick, setPick] = useState<PickerState>({ picked: null, ref: null, asIngredients: false });
  const [day, setDay] = useState<IsoDate>(place.date);
  const [slot, setSlot] = useState(place.slot ?? "snack");
  const free = useFreeForm();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const onPick = useCallback((state: PickerState) => setPick(state), []);
  const slots = slotsOf(data.plan.filter((i) => i.day === day));
  const close = (): void => void navigate(controls.closeHref);

  const save = async (): Promise<void> => {
    setError(null);
    let meal;
    if (mode === "food") {
      if (pick.ref === null) return setError(t("add.need"));
      meal = { kind: "ref", ref: pick.ref } as const;
    } else {
      const typed = free.read();
      if (typed === null) return setError(t("other.invalid"));
      meal = { kind: "free", free: typed } as const;
    }
    setSaving(true);
    const done = await controls.logOther({ day, slot, meal });
    setSaving(false);
    if (done) close();
  };

  const ready = mode === "food" ? pick.ref !== null : free.ready;

  return (
    <Sheet
      title={t("other.title")}
      subtitle={format.meal({ day, slot }, true)}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={t("other.title")}
          primary={
            <Button busy={saving} disabled={!ready} onClick={() => void save()}>
              {fill(t("other.saveTo"), { slot: format.slot(slot) })}
            </Button>
          }
        />
      }
    >
      <p className={styles["muted"]}>{t("other.hint")}</p>
      <p className={styles["muted"]}>
        <Link to={`/foods/dish?day=${day}&slot=${encodeURIComponent(slot)}`}>{t("other.dishPhoto")}</Link>
      </p>
      <div className={styles["stack"]}>
        <SegmentedControl
          layout="fill"
          label={t("other.mode")}
          value={mode}
          options={[
            { value: "food", label: t("other.modeFood") },
            { value: "free", label: t("other.modeFree") },
          ]}
          onChange={setMode}
        />
        {mode === "food" ? <RefPicker controls={controls} onChange={onPick} /> : <FreeFields form={free} format={format} />}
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
