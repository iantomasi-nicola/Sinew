import { addDays, isIsoDate, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Chip, Field, SegmentedControl } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { mondayOf } from "../mealplan/mealplan";
import { fill } from "../pantry/format";
import { CloseLink } from "./CloseLink";
import type { Controls } from "./controls";
import { copyDay, moveDay, swapWeekDays, workoutsOn } from "./training";
import styles from "./Training.module.css";

type Mode = "copy" | "move" | "swap";

/** Copy, move or swap a whole day with another: pick the action, pick the day among the other days of the week (or any date), apply. One undoable step. */
export function DaySheet({ controls }: { readonly controls: Controls }) {
  const { format, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const from = place.date;
  const [mode, setMode] = useState<Mode>("copy");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [error, setError] = useState<string | null>(null);

  const monday = mondayOf(from);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => d !== from);
  const count = workoutsOn(controls.plan, from).length;

  const apply = async (): Promise<void> => {
    if (to === null || to === from) {
      setError(t("day.need"));
      return;
    }
    if (count === 0 && mode !== "swap") {
      setError(fill(t("day.nothing"), { day: format.dayLabel(from) }));
      return;
    }
    const labels = { from: format.dayLabel(from), to: format.dayLabel(to), a: format.dayLabel(from), b: format.dayLabel(to) };
    let done: boolean;
    if (mode === "copy") {
      const ids = Array.from({ length: count }, () => controls.newId());
      done = await controls.perform({ kind: "copy-day", from, to }, (plan) => copyDay(plan, from, to, ids), fill(t("day.copied"), labels));
    } else if (mode === "move") {
      done = await controls.perform({ kind: "move-day", from, to }, (plan) => moveDay(plan, from, to), fill(t("day.moved"), labels));
    } else {
      done = await controls.perform({ kind: "swap-days", a: from, b: to }, (plan) => swapWeekDays(plan, from, to), fill(t("day.swapped"), labels));
    }
    if (done) void navigate(controls.closeHref);
  };

  return (
    <div className={styles["form"]} role="group" aria-label={fill(t("day.title"), { day: format.dayLabel(from) })}>
      <h2 className={styles["formTitle"]}>{fill(t("day.title"), { day: format.dayLabel(from) })}</h2>
      <SegmentedControl
        label={t("day.mode")}
        value={mode}
        options={[
          { value: "copy", label: t("day.copy") },
          { value: "move", label: t("day.move") },
          { value: "swap", label: t("day.swap") },
        ]}
        onChange={(value) => {
          setMode(value);
          setError(null);
        }}
      />
      <div className={styles["choices"]} role="group" aria-label={t("day.to")}>
        <span className={styles["caption"]}>{t("day.to")}</span>
        {week.map((d) => (
          <Chip key={d} selected={to === d} onToggle={(selected) => setTo(selected ? d : null)}>
            {format.dayLabel(d)}
          </Chip>
        ))}
      </div>
      <Field label={t("sheet.other")} type="date" value={to !== null && !week.includes(to) ? to : ""} onChange={(event) => setTo(isIsoDate(event.target.value) && event.target.value !== from ? event.target.value : null)} />
      {to !== null && <p className={styles["muted"]}>{fill(t(mode === "copy" ? "day.hintCopy" : mode === "move" ? "day.hintMove" : "day.hintSwap"), { from: format.dayLabel(from), to: format.dayLabel(to) })}</p>}
      <ActionBar
        tertiary={<CloseLink controls={controls} />}
        secondary={
          <Link className={buttonClassName("tonal")} to={`/training/new?day=${from}`}>
            {t("day.add")}
          </Link>
        }
        primary={<Button onClick={() => void apply()}>{t("day.apply")}</Button>}
      />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
