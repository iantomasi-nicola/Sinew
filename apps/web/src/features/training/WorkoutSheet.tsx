import { copyWorkout, moveWorkout, setLocked, type IsoDate } from "@sinew/domain";
import { ActionBar, Badge, Button, buttonClassName, Callout, ConfirmAction, Facts, Section, SegmentedControl, Sheet, TimeField, DayStrip } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { changedHere, removeOne } from "./training";
import styles from "./Training.module.css";

type Mode = "move" | "copy";

/**
 * One workout of the week: move it (day and, if wanted, time), copy it to another day, change it (the editor), or remove it. This is the
 * way to do all of it without dragging. Every action is ONE undoable step. The sheet has three parts: what the workout is (title, origin,
 * facts), what to do with it (one choice, one destination, one filled button that says both), and the removal, apart and confirmed.
 */
export function WorkoutSheet({ controls }: { readonly controls: Controls }) {
  const { format, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const workout = controls.plan.find((w) => w.id === place.id);
  const [mode, setMode] = useState<Mode>("move");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [time, setTime] = useState(workout?.startTime ?? "");
  const close = (): void => void navigate(controls.closeHref);

  if (workout === undefined) {
    return (
      <Sheet title={t("sheet")} closeLabel={t("close")} onClose={close}>
        <p className={styles["muted"]}>{t("sheet.missing")}</p>
      </Sheet>
    );
  }

  const locked = workout.locked === true;
  const name = workout.title;
  const fromIntervals = workout.source === "intervals";

  const apply = async (): Promise<void> => {
    if (to === null) return;
    const labels = { name, to: format.dayLabel(to) };
    const done =
      mode === "move"
        ? await controls.perform({ kind: "move", name, to }, (plan) => moveWorkout(plan, workout.id, to, time === "" ? undefined : time), fill(t("moved"), labels))
        : await controls.perform({ kind: "copy", name, to }, (plan) => copyWorkout(plan, workout.id, to, controls.newId()), fill(t("copied"), labels));
    if (done) close();
  };

  const remove = async (): Promise<void> => {
    const done = await controls.perform({ kind: "remove", name }, (plan) => removeOne(plan, workout.id), fill(t("removed"), { name }));
    if (done) close();
  };

  const toggleLock = async (): Promise<void> => {
    const done = await controls.perform({ kind: locked ? "unlock" : "lock", name }, (plan) => setLocked(plan, workout.id, !locked), fill(t(locked ? "unlock.done" : "lock.done"), { name }));
    if (done) close();
  };

  const facts = [
    { label: t("f.day"), value: format.dateTime(workout.day) },
    ...(workout.startTime === undefined ? [] : [{ label: t("f.time"), value: workout.startTime }]),
    { label: t("f.sport"), value: format.sport(workout.sport) },
    { label: t("f.duration"), value: workout.durationSeconds === undefined ? t("f.unknown") : format.duration(workout.durationSeconds) },
  ];
  const verb = mode === "move" ? "sheet.applyMove" : "sheet.applyCopy";

  return (
    <Sheet
      title={name}
      closeLabel={t("close")}
      onClose={close}
      meta={<Badge {...(fromIntervals ? { description: t("source.intervalsHint") } : {})}>{fromIntervals ? t("source.intervals") : t("source.local")}</Badge>}
      actions={
        <ActionBar
          label={fill(t("sheet.title"), { name })}
          secondary={
            locked ? undefined : (
              <Link className={buttonClassName("tonal")} to={`/training/${workout.id}`}>
                {t("sheet.change")}
              </Link>
            )
          }
          primary={
            <Button disabled={locked || to === null} onClick={() => void apply()}>
              {to === null ? t(verb) : fill(t(`${verb}To`), { day: format.dayLabel(to) })}
            </Button>
          }
        />
      }
    >
      <Facts layout="grid" items={facts} />
      {locked && <Callout>{t("sheet.locked")}</Callout>}
      {changedHere(workout) && <Callout>{t("sheet.changedHere")} <Link className={buttonClassName("text")} to="/intervals/send">{t("sheet.sendLink")}</Link></Callout>}
      {/* The lock sits right under the facts, in one row, so it is in the first screen of the sheet and never under the action bar. */}
      <div className={styles["lockRow"]}>
        <p className={styles["muted"]}>{t("sheet.lockNote")}</p>
        <Button variant="tonal" onClick={() => void toggleLock()}>
          {t(locked ? "sheet.unlock" : "sheet.lock")}
        </Button>
      </div>
      <Section title={t("sheet.plan")}>
        <div className={styles["stack"]}>
          <SegmentedControl
            label={t("sheet.mode")}
            value={mode}
            options={[
              { value: "move", label: t("sheet.move") },
              { value: "copy", label: t("sheet.copy") },
            ]}
            onChange={setMode}
          />
          <DayStrip format={format.dayStrip} label={t("sheet.to")} anchor={workout.day} value={to} onChange={setTo} {...(mode === "move" ? { origin: workout.day } : {})} />
          {to === null && <p className={styles["muted"]}>{t("sheet.need")}</p>}
          {mode === "move" && <TimeField label={t("sheet.time")} invalid={t("err.invalid-time")} value={time} onChange={setTime} />}
          {mode === "copy" && <p className={styles["muted"]}>{t("sheet.copyNote")}</p>}
        </div>
      </Section>
      <Section title={t("sheet.removal")}>
        <div className={styles["stack"]}>
          {fromIntervals && <p className={styles["muted"]}>{t("sheet.removeIntervals")}</p>}
          <div>
            <ConfirmAction
              label={t("sheet.remove")}
              prompt={fill(t("sheet.removeAsk"), { name })}
              confirmLabel={t("sheet.remove")}
              cancelLabel={t("sheet.keep")}
              disabled={locked}
              onConfirm={() => void remove()}
            />
          </div>
          {controls.error !== null && (
            <p className={styles["error"]} role="alert">
              {controls.error}
            </p>
          )}
        </div>
      </Section>
    </Sheet>
  );
}
