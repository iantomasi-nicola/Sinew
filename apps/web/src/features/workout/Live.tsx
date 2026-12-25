import { ActionBar, Button, buttonClassName, Card, EmptyState, Facts, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { Link, useNavigate } from "react-router";
import { useAppData } from "../../data/AppData";
import { ConfirmPanel } from "./ConfirmPanel";
import { LivePanel } from "./LivePanel";
import { fill } from "./messages";
import { isActive } from "./model";
import { phaseDetail, phaseName, phasePosition, phaseSummary } from "./phaseText";
import { Done, Summary } from "./Summary";
import { useLiveSession, type LiveController } from "./useLiveSession";
import { useWakeLock } from "./useWakeLock";
import { useWorkoutText, type WorkoutText } from "./useWords";
import { useState } from "react";
import styles from "./Live.module.css";

/** `/workout/live` — the session in progress: ready, running, paused, the summary and the saved or discarded end. */
export function Live() {
  const text = useWorkoutText();
  const live = useLiveSession(text.speech, text.language);
  const data = useAppData();
  const navigate = useNavigate();
  const runtime = data.phase === "ready" ? data.runtime : null;
  const { session, needsResume } = live;
  const status = session?.state.status;
  // The screen stays on from the moment the person is about to start until the session is over.
  useWakeLock(session !== null && !needsResume && status !== undefined && (status === "ready" || isActive(status)));

  if (session === null) {
    return (
      <>
        <PageHeader title={text.t("live.title")} />
        <EmptyState title={text.t("live.empty")} action={<Link to="/workout" className={buttonClassName("filled")}>{text.t("live.emptyAction")}</Link>}>
          {text.t("live.emptyBody")}
        </EmptyState>
      </>
    );
  }
  const close = (to = "/workout"): void => {
    live.forget();
    void navigate(to);
  };
  if (needsResume) return <Resume live={live} text={text} />;
  if (live.view === null) return null;
  // The status the screen shows is the settled one: a phase that has just run out counts even before it is written down.
  switch (live.view.status) {
    case "ready":
      return <Ready live={live} text={text} onChange={() => close()} />;
    case "running":
    case "resting":
    case "paused":
      return <LivePanel view={live.view} live={live} text={text} />;
    case "finishing":
      return <Summary live={live} runtime={runtime} text={text} />;
    case "saved":
    case "discarded":
      return <Done live={live} runtime={runtime} text={text} onClose={() => close()} onToday={() => close("/")} />;
  }
}

/** Phases listed before the start, so the person sees what comes first without opening anything. */
const FIRST_PHASES = 4;

function Ready({ live, text, onChange }: { readonly live: LiveController; readonly text: WorkoutText; readonly onChange: () => void }) {
  const { t } = text;
  const state = live.session?.state;
  if (state === undefined) return null;
  return (
    <>
      <PageHeader title={state.title ?? t("pick.titleFallback")} subtitle={t("live.ready")} />
      <Card>
        <p className={styles["detail"]}>{t("live.readyBody")}</p>
        <Facts items={[{ label: t("live.phasesCount"), value: String(state.phases.length) }]} />
      </Card>
      <Section title={t("live.startsWith")}>
        <List label={t("live.startsWith")}>
          {state.phases.slice(0, FIRST_PHASES).map((p) => (
            <ListItem key={p.index} title={phaseName(p, text.words)} description={phasePosition(p, text.words) === phaseName(p, text.words) ? undefined : phasePosition(p, text.words)} value={phaseDetail(p, text.words) ?? undefined} />
          ))}
        </List>
      </Section>
      <ActionBar
        sticky
        label={t("live.ready")}
        tertiary={
          <Button variant="text" onClick={onChange}>
            {t("live.change")}
          </Button>
        }
        primary={
          <Button
            onClick={() => {
              live.unlock();
              live.dispatch({ type: "begin" });
            }}
          >
            {t("live.begin")}
          </Button>
        }
      />
    </>
  );
}

/** A session found in storage when the page opened: nothing plays and nothing moves until the person decides. */
function Resume({ live, text }: { readonly live: LiveController; readonly text: WorkoutText }) {
  const { t } = text;
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const state = live.session?.state;
  const view = live.view;
  if (state === undefined || view === null) return null;
  const title = state.title ?? t("pick.titleFallback");
  const seen = live.lastSeenMs;
  const body = seen === null ? fill(t("live.resume.bodyNoSeen"), { title }) : fill(t("live.resume.body"), { title, seen: text.time(seen) });
  const where = view.phase === null ? null : fill(t("live.resume.now"), { phase: phaseSummary(view.phase, text.words) });

  const finishAndSave = (): void => {
    // The session ends where the app was last seen alive, not now: the time away is not training.
    const lastAlive = Math.max(seen ?? state.clockMs, state.clockMs);
    live.acknowledge();
    live.dispatch({ type: "finish" }, Math.min(lastAlive, Math.max(Date.now(), state.clockMs)));
  };

  return (
    <>
      <PageHeader title={t("live.resume.title")} />
      <Card>
        <p className={styles["detail"]}>{body}</p>
        {where !== null && view.status !== "paused" && <p className={styles["detail"]}>{where}</p>}
        {view.status === "paused" && <p className={styles["detail"]}>{t("live.resume.paused")}</p>}
      </Card>
      {confirmingDiscard ? (
        <ConfirmPanel
          title={t("sum.discardConfirm.title")}
          body={t("sum.discardConfirm.body")}
          yes={t("sum.discardConfirm.yes")}
          no={t("ctl.endConfirm.no")}
          onYes={() => {
            // Not forgotten at once: the discard is written down and can be undone from the next screen.
            live.acknowledge();
            live.dispatch({ type: "discard", confirm: true });
          }}
          onNo={() => setConfirmingDiscard(false)}
        />
      ) : (
        <ActionBar
          sticky
          label={t("live.resume.title")}
          destructive={
            <Button variant="danger" onClick={() => setConfirmingDiscard(true)}>
              {t("live.resume.discard")}
            </Button>
          }
          secondary={
            <Button variant="tonal" onClick={finishAndSave}>
              {t("live.resume.finish")}
            </Button>
          }
          primary={
            <Button
              onClick={() => {
                live.unlock();
                live.acknowledge();
              }}
            >
              {t("live.resume.go")}
            </Button>
          }
        />
      )}
    </>
  );
}
