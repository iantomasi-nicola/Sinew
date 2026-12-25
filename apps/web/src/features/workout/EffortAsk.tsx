import { Section, Switch } from "@sinew/ui";
import { useEffect, useState } from "react";
import type { AppRuntime } from "../../data/types";
import { useNotifier } from "../nutrition/reminders/NotifierContext";
import { removeFrom, saveEffort } from "../training/actions";
import { EffortScale } from "../training/EffortScale";
import { EFFORTS } from "../training/load";
import { announcePending, cancelEffortReminder, readEffortReminderEnabled, scheduleEffortReminder, writeEffortReminderEnabled } from "./effort-reminder";
import styles from "./Live.module.css";
import type { WorkoutText } from "./useWords";

/**
 * After a saved workout: how hard the whole session was, 1..10, optional and one tap (SNW-5601). It writes the same record as the log's
 * detail (`session_efforts`), so the load of the week (SCI-TR-07) reads it from there. Tapping the chosen level again takes it back.
 * Below it, the optional reminder after 30 minutes: off until the person turns it on, and only with the browser's permission.
 */
export function EffortAsk({ runtime, sessionId, text }: { readonly runtime: AppRuntime | null; readonly sessionId: string; readonly text: WorkoutText }) {
  const { t } = text;
  const notifier = useNotifier();
  const [rpe, setRpe] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [remind, setRemind] = useState(readEffortReminderEnabled);
  const [blocked, setBlocked] = useState(false);

  // With the reminder on, a session still without an answer is asked again in 30 minutes; once it is answered the reminder goes.
  useEffect(() => {
    if (runtime === null) return;
    if (rpe !== null || !remind) {
      cancelEffortReminder(sessionId);
    } else if (scheduleEffortReminder({ sessionId, nowMs: runtime.data.ctx.now(), notifier })) {
      announcePending();
    }
  }, [runtime, sessionId, rpe, remind, notifier]);

  if (runtime === null) return null;

  async function choose(next: number | null): Promise<void> {
    if (runtime === null) return;
    const written = next === null ? await removeFrom(runtime.data.ctx, EFFORTS, sessionId) : await saveEffort(runtime.data.ctx, { id: sessionId, rpe: next });
    setFailed(!written.ok);
    if (written.ok) setRpe(next);
  }

  /** The permission is asked here, at the person's own tap, and never granted by default. */
  async function toggle(on: boolean): Promise<void> {
    setBlocked(false);
    if (on && notifier.permission() !== "granted" && (await notifier.ask()) !== "granted") {
      setBlocked(true);
      return;
    }
    writeEffortReminderEnabled(on);
    setRemind(on);
  }

  return (
    <Section title={t("eff.title")} meta={t("eff.optional")}>
      <EffortScale value={rpe} onChoose={(next) => void choose(next)} label={t("eff.title")} />
      <p className={styles["effortHint"]}>{t("eff.hint")}</p>
      <Switch checked={remind} onChange={(on) => void toggle(on)}>
        {t("eff.remind")}
      </Switch>
      <p className={styles["effortHint"]}>{t("eff.remindNote")}</p>
      {blocked && (
        <p className={styles["warning"]} role="alert">
          {t("eff.remindBlocked")}
        </p>
      )}
      {failed && (
        <p className={styles["warning"]} role="alert">
          {t("eff.failed")}
        </p>
      )}
    </Section>
  );
}
