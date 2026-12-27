import { type IsoDate } from "@sinew/domain";
import { ActionBar, Button, Disclosure, List, ListItem, QuietRow, SegmentedControl, Section, Sheet, DayStrip } from "@sinew/ui";
import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { OtherMeal } from "./actions";
import type { Controls } from "./controls";
import { FreeFields, useFreeForm } from "./FreeForm";
import { slotsOf, usualOffPlan, type Usual } from "./mealplan";
import { sameMealYesterday } from "./others";
import { usualNow } from "./usual";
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
  const { t, fmt } = format;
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
  // The same food is not offered twice: what is the first choice is left out of «the usual of this meal».
  const aroundId = (u: OtherMeal): string | null => (u.kind === "ref" ? (u.ref.kind === "food" ? u.ref.foodId : u.ref.kind === "recipe" ? u.ref.recipeId : null) : null);
  const usualAll = useMemo(() => usualOffPlan(data.log, slot, data), [data, slot]);
  // The first choice: what is usually eaten around this hour, and what was eaten in this meal yesterday: each one tap, with «Annulla».
  const clock = new Date(controls.ctx.now());
  const minutes = clock.getHours() * 60 + clock.getMinutes();
  const around = useMemo(() => usualNow(data.log, data, controls.today, minutes), [data, controls.today, minutes]);
  const yesterday = useMemo(() => sameMealYesterday(data.log, data, day, slot), [data, day, slot]);
  const usual = around === null ? usualAll : usualAll.filter((u) => aroundId(u.meal) !== aroundId(around.meal));
  const aroundName = around === null ? "" : format.entryName(around.name, around.meal.ref);
  const logAround = async (): Promise<void> => {
    if (around === null) return;
    setSaving(true);
    const done = await controls.logOther({ day, slot, meal: around.meal });
    setSaving(false);
    if (done) close();
  };
  const logYesterday = async (): Promise<void> => {
    setSaving(true);
    const done = await controls.logOthers({ day, slot, meals: yesterday });
    setSaving(false);
    if (done) close();
  };
  const describe = (u: Usual): string => {
    const what = u.meal.kind === "free" ? `${fmt.number(Math.round(u.meal.free.kcal))} kcal` : format.quantity(u.meal.ref);
    return `${what} · ${u.count > 0 ? fill(t("other.usualCount"), { count: String(u.count) }) : t("mark.favourite")}`;
  };
  const logUsual = async (u: Usual): Promise<void> => {
    setSaving(true);
    const done = await controls.logOther({ day, slot, meal: u.meal });
    setSaving(false);
    if (done) close();
  };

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
      focusField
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
      {(around !== null || yesterday.length > 0) && (
        <Section title={t("other.firstTitle")}>
          <List label={t("other.firstTitle")}>
            {around !== null && (
              <ListItem
                title={aroundName}
                description={`${format.quantity(around.meal.ref)} · ${fill(t("other.nowCount"), { count: String(around.count) })}`}
                action={
                  <Button variant="tonal" disabled={saving} aria-label={fill(t("other.logAria"), { name: aroundName, slot: format.slot(slot) })} onClick={() => void logAround()}>
                    {t("other.usualLog")}
                  </Button>
                }
              />
            )}
            {yesterday.length > 0 && (
              <ListItem
                title={t("other.yesterday")}
                description={yesterday.map((m) => (m.label === "" ? t("treat.name") : m.label)).join(" · ")}
                action={
                  <Button variant="tonal" disabled={saving} aria-label={fill(t("other.yesterdayAria"), { slot: format.slot(slot) })} onClick={() => void logYesterday()}>
                    {t("other.usualLog")}
                  </Button>
                }
              />
            )}
          </List>
        </Section>
      )}
      {usual.length > 0 && (
        <Section title={fill(t("other.usual"), { slot: format.slot(slot) })}>
          <List label={fill(t("other.usual"), { slot: format.slot(slot) })}>
            {usual.map((u, i) => (
              <ListItem
                key={`${String(i)}:${u.label}`}
                title={u.label === "" ? t("treat.name") : u.label}
                description={describe(u)}
                action={
                  <Button variant="tonal" disabled={saving} onClick={() => void logUsual(u)}>
                    {t("other.usualLog")}
                  </Button>
                }
              />
            ))}
          </List>
        </Section>
      )}
      <QuietRow>
        <Link to={`/foods/dish?day=${day}&slot=${encodeURIComponent(slot)}`}>{t("other.dishPhoto")}</Link>
      </QuietRow>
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
