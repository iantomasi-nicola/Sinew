import { addDays, copyDay, isIsoDate, moveMealDay, swapMealDays, swapMeals, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, Chip, Field, SegmentedControl } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { mondayOf, slotsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { CloseLink } from "./CloseLink";

type Mode = "copy" | "move" | "swap" | "meals";

/**
 * Copy, move or swap one day with another. This is the way to do it without dragging: pick the action, pick the destination
 * among the other days of the week (large targets) or any date, and apply. One undoable step either way.
 */
export function DaySheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const from = place.date;
  const [mode, setMode] = useState<Mode>("copy");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slots = slotsOf(data.plan.filter((i) => i.day === place.date));
  const [first, setFirst] = useState<string>(place.slot ?? slots[0] ?? "breakfast");
  const [second, setSecond] = useState<string | null>(null);
  const [secondDay, setSecondDay] = useState<IsoDate>(place.date);

  const monday = mondayOf(from);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => d !== from);
  const count = data.plan.filter((i) => i.day === from).length;

  const apply = async (): Promise<void> => {
    if (mode === "meals") {
      if (second === null || (secondDay === from && second === first)) {
        setError(t("da.mealsNeed"));
        return;
      }
      const other = second;
      const here = { day: from, slot: first };
      const there = { day: secondDay, slot: other };
      const action = { kind: "swap-meals", a: here, b: there } as const;
      const done = await controls.perform(action, (items) => swapMeals(items, here, there), fill(t("da.mealsSwapped"), { a: format.meal(here, from !== secondDay), b: format.meal(there, from !== secondDay) }));
      if (done) void navigate(controls.closeHref);
      else setError(t("da.locked"));
      return;
    }
    if (to === null || to === from) {
      setError(t("da.need"));
      return;
    }
    const labels = { from: format.dayLabel(from), to: format.dayLabel(to), a: format.dayLabel(from), b: format.dayLabel(to) };
    if (count === 0 && mode !== "swap") {
      setError(fill(t("da.nothing"), { day: labels.from }));
      return;
    }
    let done = false;
    if (mode === "copy") {
      const ids = Array.from({ length: count }, () => controls.newId());
      done = await controls.perform({ kind: "copy-day", from, to }, (items) => copyDay(items, from, to, ids), fill(t("da.copied"), labels));
    } else if (mode === "move") {
      done = await controls.perform({ kind: "move-day", from, to }, (items) => moveMealDay(items, from, to), fill(t("da.moved"), labels));
    } else {
      done = await controls.perform({ kind: "swap-days", a: from, b: to }, (items) => swapMealDays(items, from, to), fill(t("da.swapped"), labels));
    }
    if (done) void navigate(controls.closeHref);
    else setError(mode === "swap" ? t("da.locked") : t("da.need"));
  };

  const hint = mode === "meals" ? (second === null ? null : fill(t("da.hintSwapMeals"), { a: format.meal({ day: from, slot: first }, from !== secondDay), b: format.meal({ day: secondDay, slot: second }, from !== secondDay) })) : to === null ? null : fill(t(mode === "copy" ? "da.hintCopy" : mode === "move" ? "da.hintMove" : "da.hintSwap"), { from: format.dayLabel(from), to: format.dayLabel(to) });

  return (
    <div className={styles["form"]} role="group" aria-label={fill(t("da.title"), { day: format.dayLabel(from) })}>
      <h2 className={styles["formTitle"]}>{fill(t("da.title"), { day: format.dayLabel(from) })}</h2>
      <SegmentedControl
        label={t("da.mode")}
        value={mode}
        options={[
          { value: "copy", label: t("da.copy") },
          { value: "move", label: t("da.move") },
          { value: "swap", label: t("da.swap") },
          { value: "meals", label: t("da.swapMeals") },
        ]}
        onChange={(value) => {
          setMode(value);
          setError(null);
        }}
      />
      {mode === "meals" ? (
        <>
          <div className={styles["choices"]} role="group" aria-label={t("da.firstMeal")}>
            <span className={styles["caption"]}>{t("da.firstMeal")}</span>
            {slots.map((slot) => (
              <Chip key={slot} selected={first === slot} onToggle={() => setFirst(slot)}>
                {format.slot(slot)}
              </Chip>
            ))}
          </div>
          <div className={styles["choices"]} role="group" aria-label={t("da.secondDay")}>
            <span className={styles["caption"]}>{t("da.secondDay")}</span>
            {[from, ...week].map((d) => (
              <Chip key={d} selected={secondDay === d} onToggle={() => { setSecondDay(d); setSecond(null); }}>
                {d === from ? `${format.dayLabel(d)} · ${t("da.sameDay")}` : format.dayLabel(d)}
              </Chip>
            ))}
          </div>
          <Field label={t("da.other")} type="date" value={[from, ...week].includes(secondDay) ? "" : secondDay} onChange={(event) => { if (isIsoDate(event.target.value)) { setSecondDay(event.target.value); setSecond(null); } }} />
          <div className={styles["choices"]} role="group" aria-label={t("da.secondMeal")}>
            <span className={styles["caption"]}>{t("da.secondMeal")}</span>
            {slotsOf(data.plan.filter((i) => i.day === secondDay)).map((slot) => (
              <Chip key={slot} selected={second === slot} onToggle={(selected) => setSecond(selected ? slot : null)}>
                {format.slot(slot)}
              </Chip>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className={styles["choices"]} role="group" aria-label={t("da.to")}>
            <span className={styles["caption"]}>{t("da.to")}</span>
            {week.map((d) => (
              <Chip key={d} selected={to === d} onToggle={(selected) => setTo(selected ? d : null)}>
                {format.dayLabel(d)}
              </Chip>
            ))}
          </div>
          <Field label={t("da.other")} type="date" value={to !== null && !week.includes(to) ? to : ""} onChange={(event) => setTo(isIsoDate(event.target.value) ? event.target.value : null)} />
        </>
      )}
      {hint !== null && <p className={styles["muted"]}>{hint}</p>}
      <ActionBar tertiary={<CloseLink controls={controls} />} primary={<Button onClick={() => void apply()}>{t("da.apply")}</Button>} />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
