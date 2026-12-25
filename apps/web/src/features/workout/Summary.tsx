import { putRecord, removeRecord, workoutSessionToData } from "@sinew/data";
import { type SessionSet, type WorkoutSession } from "@sinew/domain";
import { toSavedSession } from "@sinew/domain/live-workout";
import { ActionBar, Button, Card, Facts, List, ListItem, Metric, PageHeader, Section } from "@sinew/ui";
import { useMemo, useState } from "react";
import type { AppRuntime } from "../../data/types";
import { ConfirmPanel } from "./ConfirmPanel";
import { removeFrom } from "../training/actions";
import { EFFORTS } from "../training/load";
import { EffortAsk } from "./EffortAsk";
import { fill } from "./messages";
import { canUndo, formatClock } from "./model";
import { phaseDetail, phaseName, phasePosition } from "./phaseText";
import type { LiveController } from "./useLiveSession";
import type { WorkoutText } from "./useWords";
import styles from "./Live.module.css";

/** The collection the finished sessions go to; the bridge of `@sinew/data` checks every record on the way in. */
export const WORKOUT_SESSIONS = "workout_sessions";

interface Props {
  readonly live: LiveController;
  readonly runtime: AppRuntime | null;
  readonly text: WorkoutText;
}

function resultText(set: SessionSet, text: WorkoutText): string | undefined {
  const r = set.result;
  if (r === undefined) return undefined;
  const { t, words } = text;
  const parts: string[] = [];
  if (r.rounds !== undefined) parts.push(fill(t("sum.result.rounds"), { n: words.number(r.rounds) }));
  if (r.reps !== undefined) parts.push(fill(t("sum.result.reps"), { n: words.number(r.reps) }));
  if (r.loadKg !== undefined) parts.push(fill(t("load.kg"), { kg: words.number(r.loadKg) }));
  if (r.seconds !== undefined && (set.phase.kind === "interval" || set.phase.kind === "hold")) parts.push(formatClock(r.seconds, "up"));
  return parts.length === 0 ? undefined : parts.join(" · ");
}

/** The finished session before it is saved: what happened, set by set, with the way to save it, take the end back or discard it. */
export function Summary({ live, runtime, text }: Props) {
  const { t, words } = text;
  const session = live.session;
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const settled = live.view?.settled ?? null;
  const made = useMemo(() => (settled === null ? null : toSavedSession(settled)), [settled]);
  if (session === null || made === null || !made.ok) return null;
  const summary: WorkoutSession = made.value;

  async function save(): Promise<void> {
    if (runtime === null) return;
    setBusy(true);
    setFailed(false);
    // The store can refuse (full disk, closed database): that is a failed save, not a crash, and the session stays as it is.
    const put = await putRecord(runtime.data.ctx, { collection: WORKOUT_SESSIONS, id: summary.id }, workoutSessionToData(summary)).catch(() => null);
    setBusy(false);
    if (put === null || !put.ok) {
      setFailed(true);
      return;
    }
    live.unlock();
    live.dispatch({ type: "markSaved" });
  }

  const counts = summary.counts;
  const countParts = [
    counts.done > 0 ? fill(t("sum.done"), { n: counts.done }) : null,
    counts.partial > 0 ? fill(t("sum.partial"), { n: counts.partial }) : null,
    counts.skipped > 0 ? fill(t("sum.skipped"), { n: counts.skipped }) : null,
    counts.notDone > 0 ? fill(t("sum.notDone"), { n: counts.notDone }) : null,
  ].filter((x) => x !== null);

  return (
    <>
      <PageHeader title={t("sum.title")} subtitle={summary.closeReason === "completed" ? t("sum.completed") : t("sum.stopped")} />
      <Card>
        <Metric size="display" label={t("sum.active")} value={formatClock(summary.activeSeconds, "up")} note={summary.title} />
        {/* Total and pause only when there was a pause: otherwise they would repeat the training time. */}
        <Facts
          items={[
            { label: t("sum.rest"), value: formatClock(summary.restSeconds, "up") },
            ...(summary.pausedSeconds > 0
              ? [
                  { label: t("sum.paused"), value: formatClock(summary.pausedSeconds, "up") },
                  { label: t("sum.total"), value: formatClock(summary.totalSeconds, "up") },
                ]
              : []),
          ]}
        />
      </Card>
      {summary.sets.length > 0 && (
        <Section title={t("sum.sets")} meta={countParts.join(" · ")}>
          <List label={t("sum.sets")}>
            {summary.sets.map((set, index) => (
              <ListItem
                key={index}
                title={phaseName(set.phase, words)}
                description={[phasePosition(set.phase, words), phaseDetail(set.phase, words)].filter((x) => x !== null && x !== phaseName(set.phase, words)).join(" · ")}
                value={resultText(set, text)}
                valueNote={t(`sum.outcome.${set.outcome}`)}
                muted={set.outcome === "not-done" || set.outcome === "skipped"}
              />
            ))}
          </List>
        </Section>
      )}
      {failed && (
        <p className={styles["warning"]} role="alert">
          {t("sum.saveFailed")}
        </p>
      )}
      {confirmingDiscard ? (
        <ConfirmPanel
          title={t("sum.discardConfirm.title")}
          body={t("sum.discardConfirm.body")}
          yes={t("sum.discardConfirm.yes")}
          no={t("sum.discardConfirm.no")}
          onYes={() => {
            setConfirmingDiscard(false);
            live.dispatch({ type: "discard", confirm: true });
          }}
          onNo={() => setConfirmingDiscard(false)}
        />
      ) : (
        <ActionBar
          sticky
          label={t("sum.title")}
          destructive={
            <Button variant="danger" onClick={() => setConfirmingDiscard(true)}>
              {t("sum.discard")}
            </Button>
          }
          tertiary={
            canUndo(session, live.view?.atMs ?? session.state.clockMs) ? (
              <Button variant="text" onClick={() => live.undo()}>
                {t("sum.resumeWorkout")}
              </Button>
            ) : undefined
          }
          primary={
            <Button busy={busy || runtime === null} onClick={() => void save()}>
              {t("sum.save")}
            </Button>
          }
        />
      )}
    </>
  );
}

interface DoneProps {
  readonly live: LiveController;
  readonly runtime: AppRuntime | null;
  readonly text: WorkoutText;
  readonly onClose: () => void;
  /** After a session comes the food: back to Today, where the next meal is one tap away. */
  readonly onToday: () => void;
}

/** After saving or discarding: said once, with «Undo» (a saved session leaves the log again, a discarded one comes back) and a way out. */
export function Done({ live, runtime, text, onClose, onToday }: DoneProps) {
  const { t } = text;
  const session = live.session;
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (session === null) return null;
  const saved = session.state.status === "saved";

  async function undo(): Promise<void> {
    if (session === null) return;
    if (saved) {
      if (runtime === null) return;
      setBusy(true);
      const removed = await removeRecord(runtime.data.ctx, { collection: WORKOUT_SESSIONS, id: session.state.sessionId }).catch(() => null);
      setBusy(false);
      // «not found» means it is already out of the log: the session can come back all the same.
      if (removed === null || (!removed.ok && removed.error.code !== "not-found")) {
        setFailed(true);
        return;
      }
      // The effort said for a session that left the log leaves with it: the session can come back and is asked again.
      await removeFrom(runtime.data.ctx, EFFORTS, session.state.sessionId);
    }
    live.undo();
  }

  return (
    <>
      <PageHeader title={saved ? t("sum.saved.title") : t("sum.discarded.title")} subtitle={saved ? t("sum.saved.body") : t("sum.discarded.body")} />
      {saved && <EffortAsk runtime={runtime} sessionId={session.state.sessionId} text={text} />}
      {failed && (
        <p className={styles["warning"]} role="alert">
          {t("sum.saveFailed")}
        </p>
      )}
      <ActionBar
        label={t("sum.title")}
        tertiary={
          <Button variant="text" busy={busy} onClick={() => void undo()}>
            {saved ? t("sum.saved.undo") : t("sum.undoDiscard")}
          </Button>
        }
        {...(saved
          ? {
              secondary: (
                <Button variant="tonal" onClick={onToday}>
                  {t("sum.today")}
                </Button>
              ),
            }
          : {})}
        primary={<Button onClick={onClose}>{t("sum.close")}</Button>}
      />
    </>
  );
}
