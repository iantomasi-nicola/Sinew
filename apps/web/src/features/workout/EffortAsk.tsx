import { EFFORT_MAX, EFFORT_MIN } from "@sinew/domain";
import { Chip, Section } from "@sinew/ui";
import { useState } from "react";
import type { AppRuntime } from "../../data/types";
import { removeFrom, saveEffort } from "../training/actions";
import { EFFORTS } from "../training/load";
import styles from "./Live.module.css";
import type { WorkoutText } from "./useWords";

const LEVELS = Array.from({ length: EFFORT_MAX - EFFORT_MIN + 1 }, (_, i) => EFFORT_MIN + i);

/**
 * After a saved workout: how hard the whole session was, 1..10, optional and one tap (SNW-5601). It writes the same record as the log's
 * detail (`session_efforts`), so the load of the week (SCI-TR-07) reads it from there. Tapping the chosen level again takes it back.
 */
export function EffortAsk({ runtime, sessionId, text }: { readonly runtime: AppRuntime | null; readonly sessionId: string; readonly text: WorkoutText }) {
  const { t } = text;
  const [rpe, setRpe] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  if (runtime === null) return null;

  async function choose(level: number): Promise<void> {
    if (runtime === null) return;
    const next = rpe === level ? null : level;
    const written = next === null ? await removeFrom(runtime.data.ctx, EFFORTS, sessionId) : await saveEffort(runtime.data.ctx, { id: sessionId, rpe: next });
    setFailed(!written.ok);
    if (written.ok) setRpe(next);
  }

  return (
    <Section title={t("eff.title")} meta={t("eff.optional")}>
      <div className={styles["effortScale"]} role="group" aria-label={t("eff.title")}>
        {LEVELS.map((level) => (
          <Chip key={level} selected={rpe === level} onToggle={() => void choose(level)}>
            {String(level)}
          </Chip>
        ))}
      </div>
      <p className={styles["effortHint"]}>{t("eff.hint")}</p>
      {failed && (
        <p className={styles["warning"]} role="alert">
          {t("eff.failed")}
        </p>
      )}
    </Section>
  );
}
