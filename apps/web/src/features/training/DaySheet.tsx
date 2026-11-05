import { type IsoDate } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Section, SegmentedControl, Sheet } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { copyDay, moveDay, swapWeekDays, workoutsOn } from "./training";
import styles from "./Training.module.css";
import { WeekStrip } from "./WeekStrip";

type Mode = "copy" | "move" | "swap";

const APPLY = { copy: "day.applyCopy", move: "day.applyMove", swap: "day.applySwap" } as const;
const HINT = { copy: "day.hintCopy", move: "day.hintMove", swap: "day.hintSwap" } as const;

/**
 * Copy, move or swap a whole day with another: pick the action, pick the day (a week at a time), apply. One undoable step. The
 * filled button says the verb and the day it will act on, so what is about to happen is always in front of the thumb.
 */
export function DaySheet({ controls }: { readonly controls: Controls }) {
  const { format, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const from = place.date;
  const [mode, setMode] = useState<Mode>("copy");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = (): void => void navigate(controls.closeHref);

  const count = workoutsOn(controls.plan, from).length;

  const apply = async (): Promise<void> => {
    if (to === null || to === from) return;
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
    if (done) close();
  };

  const shownError = error ?? controls.error;

  return (
    <Sheet
      title={fill(t("day.title"), { day: format.dayLabel(from) })}
      subtitle={fill(t(count === 1 ? "load.one" : "load.other"), { count: String(count) })}
      closeLabel={t("close")}
      onClose={close}
      actions={
        <ActionBar
          label={fill(t("day.title"), { day: format.dayLabel(from) })}
          secondary={
            <Link className={buttonClassName("tonal")} to={`/training/new?day=${from}`}>
              {t("day.add")}
            </Link>
          }
          primary={
            <Button disabled={to === null} onClick={() => void apply()}>
              {to === null ? t("day.apply") : fill(t(APPLY[mode]), { day: format.dayLabel(to) })}
            </Button>
          }
        />
      }
    >
      <Section flush title={t("day.plan")}>
        <div className={styles["stack"]}>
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
          <WeekStrip controls={controls} label={t("day.to")} anchor={from} value={to} onChange={setTo} origin={from} />
          <p className={styles["muted"]}>{to === null ? t("day.need") : fill(t(HINT[mode]), { from: format.dayLabel(from), to: format.dayLabel(to) })}</p>
          {shownError !== null && (
            <p className={styles["error"]} role="alert">
              {shownError}
            </p>
          )}
        </div>
      </Section>
    </Sheet>
  );
}
