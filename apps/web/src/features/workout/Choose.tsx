import { parseScript, previewBars, workoutDuration, type Phase, type PlannedWorkout, type PreviewBar, type Workout } from "@sinew/domain";
import { start } from "@sinew/domain/live-workout";
import { ActionBar, Button, buttonClassName, Card, Disclosure, EmptyState, ErrorState, Facts, List, ListItem, PageHeader, SegmentedControl, Section, Skeleton, Split } from "@sinew/ui";
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { SupportDetail } from "../../components/SupportDetail";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useLocale } from "../../i18n/LocaleProvider";
import { useTrainingFormat } from "../training/format";
import { issueText } from "../training/issueText";
import { NextTime } from "../training/NextTime";
import { SorenessNote } from "./SorenessNote";
import { fill } from "./messages";
import { formatClock, isClosed, startSession } from "./model";
import { phaseDetail, phaseName, phasePosition } from "./phaseText";
import { hasUnrestedStrength, localDay, PLANNED_WORKOUTS, readPlanned } from "./planned";
import { clearSession, loadScript, loadSession, saveScript, saveSession } from "./storage";
import { markAcknowledged } from "./useLiveSession";
import { useWorkoutText, type WorkoutText } from "./useWords";
import styles from "./Choose.module.css";

/** A starting point for someone who has never written a script: one block of every kind the live screen knows. */
const EXAMPLE = `# Forza e corsa
10m Z1 "riscaldamento"
3x8 Pull-up +10kg rir 2 rest 90s
emom 6m (1x10 Push-up)
4x (400mtr Z4, rest 60s)`;

/** Bars drawn in the preview strip at most; a very long script is described by its facts alone. */
const MAX_STRIP = 150;

type Source = "planned" | "script";
type RestChoice = "0" | "60" | "90" | "120";

/** `/workout` — what to do today: a planned workout or a script, with a preview, and one button to start. */
export function Choose() {
  const text = useWorkoutText();
  return (
    <>
      <PageHeader title={text.t("pick.title")} subtitle={text.t("pick.lead")} />
      <WithRuntime>{(runtime) => <ChooseData runtime={runtime} text={text} />}</WithRuntime>
    </>
  );
}

function ChooseData({ runtime, text }: { readonly runtime: AppRuntime; readonly text: WorkoutText }) {
  const { t } = text;
  const [existing] = useState(() => loadSession());
  const running = existing !== null && !isClosed(existing.state.status);
  const leftover = existing !== null && !running;
  // A session that was saved or discarded and never closed is finished business: it must not block the next one.
  useEffect(() => {
    if (leftover) clearSession();
  }, [leftover]);
  if (running) {
    return (
      <Card>
        <div className={styles["running"]}>
          <p className={styles["runningTitle"]}>{t("pick.running.title")}</p>
          <p className={styles["hint"]}>{fill(t("pick.running.body"), { title: existing.state.title ?? t("pick.titleFallback") })}</p>
        </div>
        <ActionBar primary={<Link to="/workout/live" className={buttonClassName("filled")}>{t("pick.running.go")}</Link>} />
      </Card>
    );
  }
  return <Chooser runtime={runtime} text={text} />;
}

function Chooser({ runtime, text }: { readonly runtime: AppRuntime; readonly text: WorkoutText }) {
  const { t } = text;
  const words = useTrainingFormat();
  const navigate = useNavigate();
  // `/workout?planned=<id>` opens on that planned workout (the Today screen links to it); anything else is the usual choice.
  const [params] = useSearchParams();
  const wanted = params.get("planned");
  const planned = useCollection(runtime, PLANNED_WORKOUTS);
  const [today] = useState(() => localDay(Date.now()));
  const read = useMemo(() => (planned.status === "ready" ? readPlanned(planned.records, today) : null), [planned, today]);
  const [script, setScriptState] = useState(() => loadScript());
  const [picked, setPicked] = useState<Source | null>(wanted === null ? null : "planned");
  const [selectedId, setSelectedId] = useState<string | null>(wanted);
  const [rest, setRest] = useState<RestChoice>("90");
  const [startError, setStartError] = useState<{ readonly text: string; readonly detail: string } | null>(null);

  const todays = read?.workouts.filter((w) => w.day === today && w.script.trim() !== "") ?? [];
  const source: Source = picked ?? (todays.length > 0 ? "planned" : "script");
  const selected: PlannedWorkout | undefined = read?.workouts.find((w) => w.id === selectedId) ?? todays[0] ?? undefined;
  const sourceText = source === "planned" ? (selected?.script ?? "") : script;
  const parsed = useMemo(() => (sourceText.trim() === "" ? null : parseScript(sourceText)), [sourceText]);
  const workout: Workout | null = parsed !== null && parsed.ok ? parsed.value : null;
  const title = workout?.title ?? (source === "planned" ? selected?.title : undefined);
  const defaultRest = workout !== null && hasUnrestedStrength(workout) ? Number(rest) : 0;
  const built = useMemo(() => (workout === null ? null : start(workout, 0, { sessionId: "preview", ...(defaultRest > 0 ? { defaultRestSeconds: defaultRest } : {}) })), [workout, defaultRest]);
  const bars = useMemo(() => (workout === null ? [] : previewBars(workout)), [workout]);
  const duration = useMemo(() => (workout === null ? null : workoutDuration(workout)), [workout]);

  function editScript(next: string): void {
    setScriptState(next);
    saveScript(next);
    setStartError(null);
  }

  function begin(): void {
    if (workout === null) return;
    const id = runtime.data.ctx.newId();
    const made = startSession({ ...workout, title: title ?? t("pick.titleFallback") }, Date.now(), { sessionId: id, ...(defaultRest > 0 ? { defaultRestSeconds: defaultRest } : {}), ...(source === "planned" && selected !== undefined ? { sport: selected.sport } : {}) });
    if (!made.ok) {
      setStartError({ text: t("pick.startFailed"), detail: made.error.code });
      return;
    }
    saveSession(made.value);
    markAcknowledged(id);
    void navigate("/workout/live");
  }

  const chooser = (
    <div className={styles["chooser"]}>
      {/* A reminder for the choice, so it comes before the choice (on a phone it used to sit under the script, next to Start). */}
      <SorenessNote runtime={runtime} />
      <SegmentedControl
        label={t("pick.source")}
        value={source}
        options={[
          { value: "planned", label: t("pick.source.planned") },
          { value: "script", label: t("pick.source.script") },
        ]}
        onChange={(next) => {
          setPicked(next);
          setStartError(null);
        }}
      />
      {source === "planned" ? (
        planned.status === "loading" ? (
          <Skeleton height="8rem" />
        ) : planned.status === "failed" ? (
          <ErrorState retry title={t("pick.failed")}>{t("pick.failedBody")}</ErrorState>
        ) : read === null || read.workouts.length === 0 ? (
          <EmptyState title={t("pick.planned.empty")}>{t("pick.planned.emptyBody")}</EmptyState>
        ) : (
          <List label={t("pick.source.planned")}>
            {read.workouts.map((w) => (
              <ListItem
                key={w.id}
                title={w.title}
                description={[w.day === today ? t("pick.planned.today") : words.dayLabel(w.day), w.startTime, words.sport(w.sport), w.script.trim() === "" ? t("pick.planned.noScript") : undefined].filter((x) => x !== undefined && x !== "").join(" · ")}
                action={
                  <Button variant={selected?.id === w.id ? "filled" : "tonal"} aria-pressed={selected?.id === w.id} disabled={w.script.trim() === ""} onClick={() => setSelectedId(w.id)}>
                    {selected?.id === w.id ? t("pick.planned.chosen") : t("pick.planned.choose")}
                  </Button>
                }
              />
            ))}
          </List>
        )
      ) : (
        <ScriptField value={script} onChange={editScript} text={text} issues={parsed !== null && !parsed.ok ? parsed.error : []} />
      )}
      {source === "planned" && read !== null && read.workouts.some((w) => w.script.trim() === "") && <p className={styles["hint"]}>{t("pick.planned.noScriptHint")}</p>}
      {source === "planned" && read !== null && read.unreadable > 0 && <p className={styles["hint"]}>{fill(t("pick.planned.unreadable"), { count: read.unreadable })}</p>}
    </div>
  );

  return (
    <Split asideStart aside={chooser}>
      <Preview text={text} workout={workout} title={title} built={built !== null && built.ok ? built.value.phases : null} bars={bars} duration={duration} />
      <NextTime runtime={runtime} workout={workout} format={words} />
      {workout !== null && hasUnrestedStrength(workout) && (
        <Section title={t("pick.rest.label")}>
          <SegmentedControl
            label={t("pick.rest.label")}
            value={rest}
            options={[
              { value: "0", label: t("pick.rest.none") },
              { value: "60", label: "60 s" },
              { value: "90", label: "90 s" },
              { value: "120", label: "120 s" },
            ]}
            onChange={setRest}
          />
        </Section>
      )}
      {startError !== null && (
        <>
          <p className={styles["error"]} role="alert">
            {startError.text}
          </p>
          <SupportDetail detail={startError.detail} />
        </>
      )}
      {sourceText.trim() === "" && startError === null && <p className={styles["hint"]}>{t("pick.needChoice")}</p>}
      <ActionBar
        sticky
        label={t("pick.title")}
        primary={
          <Button disabled={workout === null || built === null || !built.ok} onClick={begin}>
            {t("pick.start")}
          </Button>
        }
      />
    </Split>
  );
}

interface ScriptFieldProps {
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly text: WorkoutText;
  readonly issues: readonly { readonly line: number; readonly column: number; readonly message: string }[];
}

/** The script box. A multi-line field is not in `@sinew/ui` yet; it borrows the look of `Field`, and the report asks for the pattern. */
function ScriptField({ value, onChange, text, issues }: ScriptFieldProps) {
  const { t } = text;
  const { locale } = useLocale();
  const id = useId();
  const hintId = `${id}-hint`;
  const issuesId = `${id}-issues`;
  return (
    <div className={styles["script"]}>
      <label className={styles["label"]} htmlFor={id}>
        {t("pick.script.label")}
      </label>
      <textarea
        id={id}
        className={styles["textarea"]}
        value={value}
        rows={4}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-invalid={issues.length > 0 || undefined}
        aria-describedby={issues.length > 0 ? `${hintId} ${issuesId}` : hintId}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={hintId} className={styles["hint"]}>
        {t("pick.script.hint")}
      </p>
      {issues.length > 0 && (
        <div id={issuesId} className={styles["issues"]}>
          <p className={styles["issuesTitle"]}>{t("pick.issues")}</p>
          <ul>
            {issues.slice(0, 5).map((issue, index) => (
              <li key={index}>{fill(t("pick.issue"), { line: issue.line, column: issue.column, message: issueText(issue, locale).text })}</li>
            ))}
          </ul>
        </div>
      )}
      <div className={styles["scriptActions"]}>
        <Button variant="text" onClick={() => onChange(EXAMPLE)}>
          {t("pick.script.example")}
        </Button>
        {value !== "" && (
          <Button variant="text" onClick={() => onChange("")}>
            {t("pick.script.clear")}
          </Button>
        )}
      </div>
    </div>
  );
}

interface PreviewProps {
  readonly text: WorkoutText;
  readonly workout: Workout | null;
  readonly title: string | undefined;
  readonly built: readonly Phase[] | null;
  readonly bars: readonly PreviewBar[];
  readonly duration: ReturnType<typeof workoutDuration> | null;
}

function Preview({ text, workout, title, built, bars, duration }: PreviewProps) {
  const { t, words } = text;
  if (workout === null || built === null || duration === null) {
    return null;
  }
  const total = bars.reduce((sum, bar) => sum + bar.durationSeconds, 0);
  const work = built.filter((p) => p.kind !== "rest" && p.restMinute !== true).length;
  const time = formatClock(duration.seconds, "up");
  return (
    <Card>
      <Section title={t("pick.preview")} meta={title}>
        {bars.length > 0 && bars.length <= MAX_STRIP && total > 0 && (
          <div className={styles["strip"]} aria-hidden="true">
            {bars.map((bar, index) => (
              <span
                key={index}
                className={bar.role === "rest" ? styles["restBar"] : styles["workBar"]}
                style={{ "--grow": String(bar.durationSeconds), "--height": String(Math.max(0.12, bar.height)) } as CSSProperties}
              />
            ))}
          </div>
        )}
        <Facts
          items={[
            { label: t("pick.facts.duration"), value: duration.exact ? time : fill(t("pick.facts.durationOpen"), { time }) },
            { label: t("pick.facts.phases"), value: String(built.length) },
            { label: t("pick.facts.sets"), value: String(work) },
          ]}
        />
      </Section>
      <Disclosure flush title={t("pick.phases")}>
        <List label={t("pick.phases")}>
          {built.slice(0, 200).map((phase) => (
            <ListItem key={phase.index} title={phaseName(phase, words)} description={phasePosition(phase, words) === phaseName(phase, words) ? undefined : phasePosition(phase, words)} value={phaseDetail(phase, words) ?? undefined} />
          ))}
        </List>
      </Disclosure>
    </Card>
  );
}
