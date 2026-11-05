import { type FreeIntakeInput, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, Disclosure, Field, Section, SegmentedControl, Sheet } from "@sinew/ui";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { DayPick } from "./DayPick";
import { slotsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { RefPicker, type PickerState } from "./RefPicker";
import { SlotPick } from "./SlotPick";

type Mode = "food" | "free";
type Source = "estimated" | "declared";

/** A number typed with a comma or a point; empty is «unknown» (`null`), anything else that is not a number is `"bad"`. */
function parse(text: string): number | null | "bad" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return "bad";
  return Number(trimmed.replace(",", "."));
}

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
  const [kcal, setKcal] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [label, setLabel] = useState("");
  const [source, setSource] = useState<Source>("estimated");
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
      const k = parse(kcal);
      const p = parse(protein);
      const c = parse(carbs);
      const f = parse(fat);
      if (k === null || k === "bad" || k <= 0 || p === "bad" || c === "bad" || f === "bad") return setError(t("other.invalid"));
      const free: FreeIntakeInput = { kcal: k, protein: p, carbs: c, fat: f, source, ...(label.trim() === "" ? {} : { label }) };
      meal = { kind: "free", free } as const;
    }
    setSaving(true);
    const done = await controls.logOther({ day, slot, meal });
    setSaving(false);
    if (done) close();
  };

  const ready = mode === "food" ? pick.ref !== null : kcal.trim() !== "";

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
      <Section flush title={t("other.what")}>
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
          {mode === "food" ? (
            <RefPicker controls={controls} onChange={onPick} />
          ) : (
            <>
              <Field label={t("other.kcal")} inputMode="decimal" autoComplete="off" value={kcal} onChange={(event) => setKcal(event.target.value)} />
              <Field label={t("other.label")} autoComplete="off" value={label} onChange={(event) => setLabel(event.target.value)} />
              <SegmentedControl
                layout="fill"
                label={t("other.source")}
                value={source}
                options={[
                  { value: "estimated", label: t("other.estimated") },
                  { value: "declared", label: t("other.declared") },
                ]}
                onChange={setSource}
              />
              <Disclosure title={t("other.macros")}>
                <div className={styles["stack"]}>
                  <p className={styles["muted"]}>{t("other.macrosHint")}</p>
                  <Field label={t("n.protein")} inputMode="decimal" autoComplete="off" value={protein} onChange={(event) => setProtein(event.target.value)} />
                  <Field label={t("n.carbs")} inputMode="decimal" autoComplete="off" value={carbs} onChange={(event) => setCarbs(event.target.value)} />
                  <Field label={t("n.fat")} inputMode="decimal" autoComplete="off" value={fat} onChange={(event) => setFat(event.target.value)} />
                </div>
              </Disclosure>
            </>
          )}
        </div>
      </Section>
      <Section flush title={t("other.when")}>
        <div className={styles["stack"]}>
          <DayPick format={format} label={t("add.day")} anchor={place.date} value={day} onChange={setDay} />
          <SlotPick format={format} label={t("add.meal")} slots={slots} value={slot} onChange={setSlot} />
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
