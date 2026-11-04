import { addDays, copyWorkout, isIsoDate, moveWorkout, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Chip, Facts, Field, SegmentedControl } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { mondayOf } from "../mealplan/mealplan";
import { fill } from "../pantry/format";
import { CloseLink } from "./CloseLink";
import type { Controls } from "./controls";
import { changedHere, removeOne } from "./training";
import styles from "./Training.module.css";

type Mode = "move" | "copy";

/**
 * One workout of the week: move it (day and, if wanted, time), copy it to another day, change it (the editor), or remove it. This is the
 * way to do all of it without dragging. Every action is ONE undoable step.
 */
export function WorkoutSheet({ controls }: { readonly controls: Controls }) {
  const { format, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const workout = controls.plan.find((w) => w.id === place.id);
  const [mode, setMode] = useState<Mode>("move");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [time, setTime] = useState(workout?.startTime ?? "");
  const [error, setError] = useState<string | null>(null);

  if (workout === undefined) return <p className={styles["muted"]}>{t("sheet.missing")}</p>;

  const monday = mondayOf(workout.day);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const locked = workout.locked === true;
  const name = workout.title;

  const apply = async (): Promise<void> => {
    if (to === null) {
      setError(t("sheet.need"));
      return;
    }
    const labels = { name, to: format.dayLabel(to) };
    const done =
      mode === "move"
        ? await controls.perform({ kind: "move", name, to }, (plan) => moveWorkout(plan, workout.id, to, time === "" ? undefined : time), fill(t("moved"), labels))
        : await controls.perform({ kind: "copy", name, to }, (plan) => copyWorkout(plan, workout.id, to, controls.newId()), fill(t("copied"), labels));
    if (done) void navigate(controls.closeHref);
  };

  const remove = async (): Promise<void> => {
    const done = await controls.perform({ kind: "remove", name }, (plan) => removeOne(plan, workout.id), fill(t("removed"), { name }));
    if (done) void navigate(controls.closeHref);
  };

  const facts = [
    { label: t("f.day"), value: format.dateTime(workout.day) },
    ...(workout.startTime === undefined ? [] : [{ label: t("f.time"), value: workout.startTime }]),
    { label: t("f.sport"), value: format.sport(workout.sport) },
    { label: t("f.duration"), value: workout.durationSeconds === undefined ? t("f.unknown") : format.duration(workout.durationSeconds) },
    { label: t("f.source"), value: workout.source === "intervals" ? t("source.intervals") : t("source.local") },
  ];

  return (
    <div className={styles["form"]} role="group" aria-label={fill(t("sheet.title"), { name })}>
      <h2 className={styles["formTitle"]}>{name}</h2>
      <Facts items={facts} />
      {locked && <p className={styles["muted"]}>{t("sheet.locked")}</p>}
      {changedHere(workout) && <p className={styles["muted"]}>{t("sheet.changedHere")}</p>}
      <SegmentedControl
        label={t("sheet.mode")}
        value={mode}
        options={[
          { value: "move", label: t("sheet.move") },
          { value: "copy", label: t("sheet.copy") },
        ]}
        onChange={(value) => {
          setMode(value);
          setError(null);
        }}
      />
      <div className={styles["choices"]} role="group" aria-label={t("sheet.to")}>
        <span className={styles["caption"]}>{t("sheet.to")}</span>
        {week.map((d) => (
          <Chip key={d} selected={to === d} onToggle={(selected) => setTo(selected ? d : null)}>
            {format.dayLabel(d)}
          </Chip>
        ))}
      </div>
      <Field label={t("sheet.other")} type="date" value={to !== null && !week.includes(to) ? to : ""} onChange={(event) => setTo(isIsoDate(event.target.value) ? event.target.value : null)} />
      {mode === "move" && <Field label={t("sheet.time")} type="time" value={time} onChange={(event) => setTime(event.target.value)} />}
      {mode === "copy" && <p className={styles["muted"]}>{t("sheet.copyNote")}</p>}
      {workout.source === "intervals" && <p className={styles["muted"]}>{t("sheet.removeIntervals")}</p>}
      <ActionBar
        tertiary={<CloseLink controls={controls} />}
        destructive={
          <Button variant="danger" disabled={locked} onClick={() => void remove()}>
            {t("sheet.remove")}
          </Button>
        }
        secondary={
          locked ? undefined : (
            <Link className={buttonClassName("tonal")} to={`/training/${workout.id}`}>
              {t("sheet.change")}
            </Link>
          )
        }
        primary={
          <Button disabled={locked} onClick={() => void apply()}>
            {mode === "move" ? t("sheet.applyMove") : t("sheet.applyCopy")}
          </Button>
        }
      />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
