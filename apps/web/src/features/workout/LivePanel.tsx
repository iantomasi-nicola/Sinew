import type { Phase } from "@sinew/domain";
import { ActionBar, Button, Disclosure, Facts, List, ListItem, Metric, PageHeader, VisuallyHidden } from "@sinew/ui";
import { useState, type CSSProperties, type ReactNode } from "react";
import { ConfirmPanel } from "./ConfirmPanel";
import { fill } from "./messages";
import { canUndo, formatClock, numberText, setDefaults, type LiveView } from "./model";
import { distanceText, phaseDetail, phaseName, phasePosition, phaseSummary } from "./phaseText";
import { readSetValues, SetEditor, type SetValues } from "./SetEditor";
import { SignalsPanel } from "./SignalsPanel";
import type { LiveController } from "./useLiveSession";
import type { WorkoutText } from "./useWords";
import styles from "./Live.module.css";

/** How many of the phases after the next one are listed. */
const UPCOMING = 6;

interface Props {
  readonly view: LiveView;
  readonly live: LiveController;
  readonly text: WorkoutText;
}

/** What the athlete must do to move on: a set, a distance interval, an EMOM minute not yet confirmed, an AMRAP. Otherwise the clock moves on by itself. */
function needsInput(phase: Phase, confirmed: boolean): boolean {
  if (phase.kind === "set" || phase.kind === "amrap") return true;
  if (phase.kind === "interval") return phase.distanceMeters !== undefined;
  if (phase.kind === "emom-round") return phase.restMinute !== true && !confirmed;
  return false;
}

/** The session on the move: the phase, a very large number, three or four large buttons. */
export function LivePanel({ view, live, text }: Props) {
  const { t } = text;
  const phase = view.phase;
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  if (phase === null) return null;
  const title = view.settled.title ?? t("pick.titleFallback");
  const position = phasePosition(phase, text.words);
  const name = phaseName(phase, text.words);
  const upcoming = view.settled.phases.slice(phase.index + 2, phase.index + 2 + UPCOMING);
  const remaining = view.settled.phases.length - phase.index - 2;
  const announcement = fill(t("live.announce"), { position, name });
  return (
    <>
      <PageHeader title={title} />
      <VisuallyHidden>
        <span role="status">{announcement}</span>
      </VisuallyHidden>
      {!live.kept && <p className={styles["warning"]}>{t("live.keptNot")}</p>}
      {live.error !== null && (
        <p className={styles["warning"]} role="alert">
          {t("live.refused")}
        </p>
      )}
      <div className={styles["layout"]}>
        <div className={styles["main"]}>
          <div className={styles["status"]}>
            <Facts
              layout="grid"
              items={[
                { label: t("live.total"), value: formatClock(view.elapsedSeconds, "up") },
                { label: t("live.progress"), value: fill(t("live.progressValue"), { done: view.workDone, total: view.workTotal }) },
                ...(view.rounds !== null ? [{ label: t("live.rounds"), value: text.words.number(view.rounds) }] : []),
              ]}
            />
            <div className={styles["workTrack"]} aria-hidden="true">
              <div className={styles["fill"]} style={{ "--progress": String(view.workTotal === 0 ? 0 : view.workDone / view.workTotal) } as CSSProperties} />
            </div>
          </div>
          {/* Remounted at every phase: the fields of a set start from that set's own defaults. */}
          <PhaseCard key={phase.index} view={view} phase={phase} live={live} text={text} confirmingEnd={confirmingEnd} setConfirmingEnd={setConfirmingEnd} />
        </div>
        <div className={styles["side"]}>
          {upcoming.length > 0 && (
            <Disclosure title={t("live.upcoming")} meta={remaining}>
              <List label={t("live.upcoming")}>
                {upcoming.map((p) => (
                  <ListItem key={p.index} title={phaseName(p, text.words)} description={phasePosition(p, text.words) === phaseName(p, text.words) ? undefined : phasePosition(p, text.words)} value={phaseDetail(p, text.words) ?? undefined} />
                ))}
              </List>
            </Disclosure>
          )}
          <SignalsPanel signals={live.signals} onChange={live.setSignals} text={text} onTap={live.unlock} />
        </div>
      </div>
    </>
  );
}

interface CardProps extends Props {
  readonly phase: Phase;
  readonly confirmingEnd: boolean;
  readonly setConfirmingEnd: (value: boolean) => void;
}

function PhaseCard({ view, phase, live, text, confirmingEnd, setConfirmingEnd }: CardProps) {
  const { t } = text;
  const paused = view.status === "paused";
  const input = !paused && needsInput(phase, view.confirmed);
  const [values, setValues] = useState<SetValues>(() => {
    const d = setDefaults(view.settled, phase);
    return { reps: numberText(d.reps, text.decimalComma), kg: numberText(d.kg, text.decimalComma) };
  });
  const read = phase.kind === "set" ? readSetValues(values) : {};
  const position = phasePosition(phase, text.words);
  const name = phaseName(phase, text.words);
  const detail = phase.kind === "set" ? null : phaseDetail(phase, text.words, true);
  const next = view.next === null ? t("live.last") : fill(t("live.nextLine"), { what: phaseSummary(view.next, text.words) });

  const act = (event: Parameters<LiveController["dispatch"]>[0]): void => {
    live.unlock();
    live.dispatch(event);
  };
  const done = (): void => {
    if (phase.kind === "set") {
      if (read === null) return;
      act({ type: "completeSet", ...read });
    } else {
      act({ type: "completeSet" });
    }
  };

  let hero: ReactNode;
  if (phase.kind === "set") {
    hero = <SetEditor values={values} onChange={setValues} bodyweight={phase.load !== undefined && "bodyweight" in phase.load} text={text} />;
  } else if (view.remainingSeconds !== null) {
    hero = <Metric size="display" ticking label={t("live.remaining")} value={formatClock(view.remainingSeconds, "down")} />;
  } else if (phase.distanceMeters !== undefined) {
    hero = <Metric size="display" value={distanceText(phase.distanceMeters, text.words)} />;
  } else {
    hero = null;
  }

  const skipLabel = phase.kind === "rest" ? t("ctl.skipRest") : phase.kind === "amrap" ? t("ctl.endBlock") : t("ctl.skip");
  const skipAs = (variant: "tonal" | "text") => (
    <Button variant={variant} onClick={() => act({ type: "skip" })}>
      {skipLabel}
    </Button>
  );
  const skip = skipAs("tonal");
  const pause = (
    <Button variant={input ? "tonal" : "filled"} onClick={() => act({ type: "pause" })}>
      {t("ctl.pause")}
    </Button>
  );
  const primary = paused ? (
    <Button onClick={() => act({ type: "resume" })}>{t("ctl.resume")}</Button>
  ) : phase.kind === "amrap" ? (
    <Button onClick={() => act({ type: "completeRound" })}>{t("ctl.round")}</Button>
  ) : input ? (
    <Button disabled={read === null} onClick={done}>
      {t("ctl.done")}
    </Button>
  ) : (
    pause
  );
  const secondary = paused ? undefined : input ? pause : skip;

  return (
    <div className={styles["phase"]}>
      <div className={styles["head"]}>
        {position !== name && <p className={styles["eyebrow"]}>{position}</p>}
        <h2 className={styles["name"]}>{name}</h2>
        {detail !== null && <p className={styles["detail"]}>{detail}</p>}
        {phase.kind === "emom-round" && (view.confirmed || phase.restMinute === true) && <p className={styles["detail"]}>{view.confirmed ? t("ctl.emomDone") : t("ctl.emomRest")}</p>}
      </div>
      {paused && (
        <div className={styles["paused"]}>
          <p className={styles["pausedTitle"]}>{t("live.paused")}</p>
          <p className={styles["detail"]}>{t("live.pausedBody")}</p>
        </div>
      )}
      <div className={styles["hero"]}>{hero}</div>
      {view.progress !== null && (
        <div className={styles["track"]} aria-hidden="true">
          <div className={styles["fill"]} style={{ "--progress": String(view.progress) } as CSSProperties} />
        </div>
      )}
      {phase.kind === "rest" && !paused && (
        <div className={styles["rest"]}>
          <Button variant="tonal" aria-label={t("ctl.restLessLabel")} onClick={() => act({ type: "shortenRest", seconds: 15 })}>
            {t("ctl.restLess")}
          </Button>
          <Button variant="tonal" aria-label={t("ctl.restMoreLabel")} onClick={() => act({ type: "extendRest", seconds: 15 })}>
            {t("ctl.restMore")}
          </Button>
        </div>
      )}
      <p className={styles["next"]}>{next}</p>
      {confirmingEnd ? (
        <ConfirmPanel
          title={t("ctl.endConfirm.title")}
          body={t("ctl.endConfirm.body")}
          yes={t("ctl.endConfirm.yes")}
          no={t("ctl.endConfirm.no")}
          onYes={() => {
            setConfirmingEnd(false);
            act({ type: "finish" });
          }}
          onNo={() => setConfirmingEnd(false)}
        />
      ) : (
        <div className={styles["tray"]}>
          {/* One gesture is the big one; the others share the row beside it, and the two that take back or end are quiet. */}
          <ActionBar label={t("ctl.label")} primary={primary} secondary={secondary} />
          <div className={styles["quiet"]}>
            <Button variant="danger" onClick={() => setConfirmingEnd(true)}>
              {t("ctl.end")}
            </Button>
            <Button variant="text" disabled={live.session === null || !canUndo(live.session, view.atMs)} onClick={() => live.undo()}>
              {t("ctl.undo")}
            </Button>
            {input && skipAs("text")}
          </div>
        </div>
      )}
    </div>
  );
}
