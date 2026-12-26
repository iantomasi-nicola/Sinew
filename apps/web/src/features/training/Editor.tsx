import { isIsoDate, movedPath, previewSegmentAt, type IsoDate, type PlannedWorkout, type StepPath } from "@sinew/domain";
import { DateField, TimeField, ActionBar, Button, buttonClassName, EmptyState, ErrorState, Field, Metric, PageHeader, Section, Select, Skeleton, Split } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { fill } from "../pantry/format";
import { useToday } from "../pantry/useKitchen";
import { commit, saveReferences, savePlanned } from "./actions";
import { clearDraft, draftKey, loadDraft, saveDraft, type Draft } from "./draft";
import { analyse, applyOp, EXAMPLES, savedDuration, timeOptions, type Analysis, type References, type StepOp } from "./editor";
import styles from "./Editor.module.css";
import shared from "./Training.module.css";
import { Explanation } from "./Explanation";
import { Issues } from "./Issues";
import { useTrainingFormat, type TrainingFormat } from "./format";
import { ReferencesForm } from "./ReferencesForm";
import { Steps, type StepProblem } from "./Steps";
import { changesBetween, isKnownSport, isStrengthSport, newWorkout, SPORTS, updateWorkout, type EditorValues } from "./training";
import { usePlanned, useScriptReferences } from "./useTraining";
import { NextTime } from "./NextTime";
import { WorkoutPreview } from "./WorkoutPreview";

/** `/training/new` and `/training/:id` — the script editor: text, graphic preview, what the script says, and structured edits. */
export function Editor({ id }: { readonly id: string | null }) {
  return <WithRuntime>{(runtime) => <EditorLoader runtime={runtime} id={id} />}</WithRuntime>;
}

function EditorLoader({ runtime, id }: { readonly runtime: AppRuntime; readonly id: string | null }) {
  const format = useTrainingFormat();
  const state = usePlanned(runtime);
  const references = useScriptReferences(runtime);
  const today = useToday(runtime);
  const [params] = useSearchParams();
  if (state.status === "loading" || references.status === "loading") return <Skeleton />;
  if (references.status === "failed") return <ErrorState retry title={format.fmt.t("loading.failed")}>{fill(format.fmt.t("loading.failedBody"), { message: references.message })}</ErrorState>;
  if (state.status === "failed") return <ErrorState retry title={format.fmt.t("loading.failed")}>{fill(format.fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const workout = id === null ? null : (state.plan.find((w) => w.id === id) ?? null);
  if (id !== null && workout === null) {
    return (
      <>
        <PageHeader title={format.t("e.titleEdit")} back={backLink(format)} />
        <EmptyState title={format.t("e.missing")}>{format.t("e.missingBody")}</EmptyState>
      </>
    );
  }
  const dayParam = params.get("day");
  const sportParam = params.get("sport");
  const initial: Draft =
    workout !== null
      ? { title: workout.title, sport: workout.sport, day: workout.day, startTime: workout.startTime ?? "", script: workout.script }
      : { title: "", sport: sportParam !== null && isKnownSport(sportParam) ? sportParam : "running", day: dayParam !== null && isIsoDate(dayParam) ? dayParam : today, startTime: "", script: "" };
  return <EditorForm key={id ?? "new"} runtime={runtime} workout={workout} plan={state.plan} initial={initial} initialRefs={references.references} format={format} />;
}

function backLink(format: TrainingFormat) {
  return (
    <Link className={buttonClassName("text")} to="/training">
      {format.t("e.back")}
    </Link>
  );
}

interface FormProps {
  readonly runtime: AppRuntime;
  readonly workout: PlannedWorkout | null;
  readonly plan: readonly PlannedWorkout[];
  readonly initial: Draft;
  readonly initialRefs: References;
  readonly format: TrainingFormat;
}

function EditorForm({ runtime, workout, plan, initial, initialRefs, format }: FormProps) {
  const { t, tf } = format;
  const navigate = useNavigate();
  const ctx = runtime.data.ctx;
  const dateFormat = useDateFieldFormat();
  const today = useToday(runtime);
  const key = draftKey(workout?.id);
  // The draft is read once, when the screen opens; whether it was picked up is told once too.
  const [restored, setRestored] = useState<Draft | null>(() => {
    const draft = loadDraft(key);
    return draft !== null && JSON.stringify(draft) !== JSON.stringify(initial) ? draft : null;
  });
  const [values, setValues] = useState<Draft>(restored ?? initial);
  const [refs, setRefs] = useState<References>(initialRefs);
  const [selected, setSelected] = useState<StepPath | null>(null);
  const [undoStack, setUndoStack] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  // Once the workout is saved the draft is gone for good: a later render (the plan changed) must not write it back.
  const saved = useRef(false);
  const locked = workout?.locked === true;

  // A draft worth keeping: anything that differs from what is stored (or, for a new workout, from the empty form).
  useEffect(() => {
    if (saved.current) return;
    if (JSON.stringify(values) === JSON.stringify(initial)) clearDraft(key);
    else saveDraft(key, values);
  }, [values, initial, key]);

  const analysis: Analysis = useMemo(() => analyse(values.script, refs), [values.script, refs]);
  const set = <K extends keyof Draft>(field: K, value: Draft[K]): void => setValues((v) => ({ ...v, [field]: value }));

  const selection = useMemo<ReadonlySet<number>>(() => {
    if (analysis.kind !== "ok" || selected === null) return new Set();
    const found = previewSegmentAt(analysis.workout, selected, timeOptions(refs));
    if (!found.ok) return new Set();
    const bars = new Set<number>();
    for (const s of found.value.segments) for (let i = s.firstBar; i <= s.lastBar; i += 1) bars.add(i);
    return bars;
  }, [analysis, selected, refs]);

  const jumpTo = (line: number, column: number): void => {
    const el = area.current;
    if (el === null) return;
    const lines = values.script.split("\n");
    const offset = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + Math.max(column - 1, 0);
    el.focus();
    el.setSelectionRange(offset, Math.min(offset + 1, values.script.length));
  };

  const apply = (op: StepOp): StepProblem | null => {
    const result = applyOp(values.script, op);
    if (!result.ok) return result.error.kind === "script" ? { text: t("e.fixFirst") } : { text: t("e.editRefused"), detail: result.error.error.detail };
    setUndoStack((stack) => [...stack, values.script].slice(-50));
    set("script", result.value);
    if (op.kind === "move") setSelected(movedPath(op.path, [...op.path.slice(0, -1), (op.path[op.path.length - 1] ?? 0) + (op.direction === "up" ? -1 : 2)]));
    else if (op.kind === "remove") setSelected(null);
    else if (op.kind === "insert") setSelected(op.at);
    else if (op.kind === "duplicate") setSelected([...op.path.slice(0, -1), (op.path[op.path.length - 1] ?? 0) + 1]);
    return null;
  };

  const undoEdit = (): void => {
    const previous = undoStack[undoStack.length - 1];
    if (previous === undefined) return;
    setUndoStack((stack) => stack.slice(0, -1));
    set("script", previous);
    setSelected(null);
  };

  const save = async (): Promise<void> => {
    setError(null);
    if (analysis.kind === "invalid") {
      setError(t("e.cannotSave"));
      const first = analysis.issues[0];
      if (first !== undefined) jumpTo(first.line, first.column);
      return;
    }
    if (!isIsoDate(values.day)) {
      setError(t("e.badDay"));
      return;
    }
    const sport = values.sport.trim();
    const title = values.title.trim() !== "" ? values.title.trim() : analysis.kind === "ok" && analysis.workout.title !== undefined ? analysis.workout.title : format.sport(sport === "" ? "running" : sport);
    const edited: EditorValues = { title, sport: sport === "" ? "running" : sport, day: values.day as IsoDate, startTime: values.startTime, script: values.script, durationSeconds: savedDuration(analysis) };
    setSaving(true);
    let written;
    if (workout === null) {
      const made = newWorkout(ctx.newId(), edited);
      if (!made.ok) {
        setSaving(false);
        setError(format.planError(made.error));
        return;
      }
      written = await savePlanned(ctx, made.value);
    } else {
      const next = updateWorkout(plan, workout.id, edited);
      if (!next.ok) {
        setSaving(false);
        setError(format.planError(next.error));
        return;
      }
      written = await commit(ctx, changesBetween(plan, next.value));
    }
    setSaving(false);
    if (!written.ok) {
      setError(fill(t("failed"), { reason: written.error }));
      return;
    }
    saved.current = true;
    clearDraft(key);
    void navigate(`/training?date=${edited.day}`);
  };

  const discard = (): void => {
    clearDraft(key);
    setValues(initial);
    setRestored(null);
    setUndoStack([]);
    setSelected(null);
  };

  const exampleText = isStrengthSport(values.sport) ? EXAMPLES.strength : EXAMPLES.endurance;
  const sports = isKnownSport(values.sport) || values.sport === "" ? SPORTS : [...SPORTS, values.sport];
  const status =
    analysis.kind === "empty"
      ? t("e.status.empty")
      : analysis.kind === "invalid"
        ? tf(analysis.issues.length === 1 ? "e.status.error.one" : "e.status.error.other", { count: String(analysis.issues.length) })
        : tf("e.status.ok", { steps: String(analysis.explanation.steps.length + analysis.explanation.blocks.length) });
  const shownTotal = analysis.kind === "ok" ? analysis.shown : null;

  const aside = (
    <>
      {analysis.kind === "ok" ? (
        <>
          <WorkoutPreview
            bars={analysis.bars}
            selected={selection}
            style={isStrengthSport(values.sport) ? "strength" : "endurance"}
            label={tf("e.previewLabel", { bars: String(analysis.bars.length), time: format.duration(shownTotal === null ? null : shownTotal.seconds) })}
            onSelect={setSelected}
          />
          <Metric label={t("x.total")} value={shownTotal === null ? null : format.timeTotal(analysis.explanation.summary.total)} size="display" note={analysis.explanation.summary.total.seconds === null ? t("e.partialNote") : undefined} />
        </>
      ) : (
        <EmptyState title={analysis.kind === "empty" ? t("e.preview.empty") : t("e.preview.invalid")}>{analysis.kind === "empty" ? t("e.preview.emptyBody") : t("e.preview.invalidBody")}</EmptyState>
      )}
    </>
  );

  return (
    <>
      <PageHeader title={workout === null ? t("e.titleNew") : t("e.titleEdit")} subtitle={workout === null ? t("e.leadNew") : workout.title} back={backLink(format)} />
      {restored !== null && (
        <p className={styles["banner"]} role="status">
          {t("e.draftRestored")}{" "}
          <Button variant="text" onClick={discard}>
            {t("e.draftDiscard")}
          </Button>
        </p>
      )}
      {locked && (
        <p className={styles["banner"]} role="status">
          {t("e.locked")}
        </p>
      )}
      <Split aside={aside}>
        <div className={styles["form"]}>
          <Field label={t("e.name")} value={values.title} placeholder={analysis.kind === "ok" && analysis.workout.title !== undefined ? analysis.workout.title : format.sport(values.sport)} disabled={locked} onChange={(event) => set("title", event.target.value)} hint={t("e.nameHint")} />
          <div className={shared["pair"]}>
            <label className={shared["selectRow"]}>
              {t("f.sport")}
              <Select value={values.sport} disabled={locked} onChange={(event) => set("sport", event.target.value)}>
                {sports.map((sport) => (
                  <option key={sport} value={sport}>
                    {format.sport(sport)}
                  </option>
                ))}
              </Select>
            </label>
            <DateField label={t("f.day")} format={dateFormat} today={today} value={values.day} disabled={locked} onChange={(day) => set("day", day)} />
          </div>
          <TimeField label={t("sheet.time")} invalid={t("sheet.timeInvalid")} value={values.startTime} disabled={locked} onChange={(startTime) => set("startTime", startTime)} />

          <div className={styles["scriptBlock"]}>
            <label className={styles["scriptLabel"]} htmlFor="training-script">
              {t("e.script")}
            </label>
            <textarea
              id="training-script"
              ref={area}
              className={styles["script"]}
              rows={10}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              wrap="off"
              value={values.script}
              disabled={locked}
              aria-invalid={analysis.kind === "invalid" || undefined}
              aria-describedby="training-script-status"
              onChange={(event) => set("script", event.target.value)}
            />
            <p id="training-script-status" className={analysis.kind === "invalid" ? shared["error"] : shared["muted"]} role="status">
              {status}
            </p>
            {analysis.kind === "empty" && !locked && (
              <div>
                <Button variant="tonal" onClick={() => set("script", exampleText)}>
                  {t("e.example")}
                </Button>
              </div>
            )}
            {analysis.kind === "invalid" && <Issues issues={analysis.issues} script={values.script} format={format} onJump={jumpTo} />}
          </div>

          {analysis.kind === "ok" && !locked && (
            <Section
              title={t("s.title")}
              action={
                <Button variant="text" disabled={undoStack.length === 0} onClick={undoEdit}>
                  {t("e.undoEdit")}
                </Button>
              }
            >
              <Steps workout={analysis.workout} selected={selected} onSelect={setSelected} onApply={apply} format={format} />
            </Section>
          )}

          <NextTime runtime={runtime} workout={analysis.kind === "ok" ? analysis.workout : null} format={format} />
          {analysis.kind === "ok" && <Explanation workout={analysis.workout} explanation={analysis.explanation} format={format} referencesHint={refs.distancePaceSecondsPerKm === undefined && refs.secondsPerRep === undefined && refs.defaultRestSeconds === undefined} />}

          <ReferencesForm
            refs={refs}
            format={format}
            onChange={(next) => {
              setRefs(next);
              void saveReferences(ctx, next);
            }}
          />

          <ActionBar
            sticky
            secondary={
              <Link className={buttonClassName("tonal")} to="/training">
                {t("e.cancel")}
              </Link>
            }
            primary={
              <Button disabled={saving || locked} onClick={() => void save()}>
                {workout === null ? t("e.create") : t("e.save")}
              </Button>
            }
          />
          {error !== null && (
            <p className={shared["error"]} role="alert">
              {error}
            </p>
          )}
        </div>
      </Split>
    </>
  );
}
