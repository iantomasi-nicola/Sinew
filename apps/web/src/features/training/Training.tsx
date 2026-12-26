import { addDays, copyWorkout, moveWorkout, type PlannedWorkout, type Result, type TrainingPlanError } from "@sinew/domain";
import { Button, buttonClassName, EmptyState, ErrorState, IconButton, PageHeader, Skeleton, Snackbar, SwipeRow } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { Icon } from "../../icons/Icon";
import { swipeOf } from "../gestures/swipeOf";
import { mondayOf } from "../mealplan/mealplan";
import { QuietLink } from "../mealplan/QuietLink";
import { fill } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { useToday } from "../pantry/useKitchen";
import { commit } from "./actions";
import type { Controls } from "./controls";
import { DaySheet } from "./DaySheet";
import { useTrainingFormat } from "./format";
import { perform as performStep, redoStep, undoStep, type PlanHistory, type Step } from "./planHistory";
import { buildWeek, changedHere, type Action, type DayModel, type Edit } from "./training";
import styles from "./Training.module.css";
import { parsePlace, toSearch, type Place } from "./url";
import { usePlanned } from "./useTraining";
import { WorkoutSheet } from "./WorkoutSheet";

/** `/training` — the plan of the week: seven days with their workouts, which are moved, copied, changed and removed with undo. */
export function Training() {
  return <WithRuntime>{(runtime) => <TrainingScreen runtime={runtime} />}</WithRuntime>;
}

type Notice = { readonly text: string; readonly error?: boolean; readonly undoable?: boolean };

const WORKOUT_TYPE = "application/x-sinew-workout";

function TrainingScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useTrainingFormat();
  const { t, fmt } = format;
  const today = useToday(runtime);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const state = usePlanned(runtime);
  const place = useMemo(() => parsePlace(params, today), [params, today]);
  const [history, setHistory] = useState<PlanHistory | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The latest plan, readable inside handlers without making them change on every write.
  const live = useRef<readonly PlannedWorkout[]>([]);
  if (state.status === "ready") live.current = state.plan;
  const ctx = runtime.data.ctx;

  const say = useCallback((text: string, error = false) => setNotice({ text, ...(error ? { error } : {}) }), []);

  const write = useCallback(
    async (step: Step, text: string, undoable: boolean): Promise<boolean> => {
      const written = await commit(ctx, step.changes);
      if (!written.ok) {
        say(fill(t("failed"), { reason: written.error }), true);
        return false;
      }
      setHistory(step.history);
      setNotice({ text, ...(undoable ? { undoable } : {}) });
      return true;
    },
    [ctx, say, t],
  );

  const perform = useCallback(
    async (action: Action, edit: Edit, done: string): Promise<boolean> => {
      const step = performStep(history, live.current, action, edit);
      if (!step.ok) {
        say(format.planError(step.error), true);
        return false;
      }
      return write(step.value, done, true);
    },
    [history, say, format, write],
  );

  const undo = useCallback(async (): Promise<void> => {
    const step = undoStep(history);
    if (step !== null) await write(step, "", false);
    setNotice(null);
  }, [history, write]);
  const redo = useCallback(async (): Promise<void> => {
    const step = redoStep(history);
    if (step !== null) await write(step, "", false);
    setNotice(null);
  }, [history, write]);

  // An error belongs to the sheet it happened in: opening or closing a sheet forgets it.
  useEffect(() => {
    setNotice((current) => (current?.error === true ? null : current));
  }, [place.sheet, place.id]);

  // Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z, except while typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      void (event.shiftKey ? redo() : undo());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;

  // An error is said inside an open sheet: the sheet is modal, so a snackbar would sit behind it.
  const sheetError = place.sheet !== null && notice?.error === true ? notice.text : null;
  const href = (change: Partial<Place>): string => `/training${toSearch({ date: place.date, ...change }, today)}`;
  const controls: Controls = { format, plan: state.plan, place, today, href, perform, newId: () => ctx.newId(), closeHref: href({ sheet: null, id: null }), error: sheetError, ctx, say };

  const monday = mondayOf(place.date);
  const week = buildWeek(state.plan, monday);
  const step = (days: number): string => href({ date: addDays(place.date, days), sheet: null, id: null });
  const undoText = history !== null && undoStep(history) !== null ? fill(t("undoLabel"), { action: format.action(history.present.label ?? { kind: "remove", name: "" }) }) : t("undo");
  const nextRedo = history?.future[0]?.label;
  const redoText = nextRedo !== undefined ? fill(t("redoLabel"), { action: format.action(nextRedo) }) : t("redo");
  const problems: Problem[] = state.unreadable.map((row) => ({ kind: "unreadable", row }));
  const newHref = `/training/new?day=${place.date}`;

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("lead")}
        action={
          <Link className={buttonClassName("filled")} to={newHref}>
            {t("new")}
          </Link>
        }
      />
      <div className={styles["toolbar"]} role="toolbar" aria-label={t("week")}>
        <div className={styles["nav"]}>
          <IconButton label={t("prev")} onClick={() => void navigate(step(-7))}>
            <Icon name="back" />
          </IconButton>
          <span className={styles["range"]} aria-live="polite">
            {fill(t("weekOf"), { from: fmt.day(monday), to: fmt.day(addDays(monday, 6)) })}
          </span>
          <IconButton label={t("next")} onClick={() => void navigate(step(7))}>
            <Icon name="forward" />
          </IconButton>
          <Link className={buttonClassName("tonal")} to={href({ date: today, sheet: null, id: null })}>
            {t("today")}
          </Link>
        </div>
        {(undoStep(history) !== null || redoStep(history) !== null) && (
          <div className={styles["history"]}>
            <Button variant="text" disabled={undoStep(history) === null} onClick={() => void undo()} aria-label={undoText} title={undoText}>
              {t("undo")}
            </Button>
            <Button variant="text" disabled={redoStep(history) === null} onClick={() => void redo()} aria-label={redoText} title={redoText}>
              {t("redo")}
            </Button>
          </div>
        )}
      </div>

      {place.sheet === "workout" && <WorkoutSheet controls={controls} />}
      {place.sheet === "day" && <DaySheet controls={controls} />}

      <WeekView controls={controls} week={week} />

      {state.plan.length === 0 && <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState>}
      <Problems problems={problems} foods={new Map()} />

      {notice !== null && sheetError === null && (
        <Snackbar
          {...(notice.error ? { error: true } : {})}
          action={
            notice.undoable && history !== null ? (
              <Button variant="text" onClick={() => void undo()}>
                {t("undo")}
              </Button>
            ) : undefined
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}

function WeekView({ controls, week }: { readonly controls: Controls; readonly week: readonly DayModel[] }) {
  const { format, place } = controls;
  const { t } = format;
  const [over, setOver] = useState<string | null>(null);

  const onDrop = (event: DragEvent, to: DayModel["day"]): void => {
    event.preventDefault();
    setOver(null);
    const id = event.dataTransfer.getData(WORKOUT_TYPE);
    const workout = id === "" ? undefined : controls.plan.find((w) => w.id === id);
    if (workout === undefined || workout.day === to) return;
    const edit = (plan: readonly PlannedWorkout[]): Result<readonly PlannedWorkout[], TrainingPlanError> => moveWorkout(plan, id, to);
    void controls.perform({ kind: "move", name: workout.title, to }, edit, fill(t("moved"), { name: workout.title, to: format.dayLabel(to) }));
  };

  /** The swipe of a row: the same copy as «Copia» in the sheet, on the same day (a locked workout copies too: the copy is a free local draft). */
  const duplicate = (workout: PlannedWorkout): void => {
    const newId = controls.newId();
    const edit = (plan: readonly PlannedWorkout[]): Result<readonly PlannedWorkout[], TrainingPlanError> => copyWorkout(plan, workout.id, workout.day, newId);
    void controls.perform({ kind: "copy", name: workout.title, to: workout.day }, edit, fill(t("copied"), { name: workout.title, to: format.dayLabel(workout.day) }));
  };

  return (
    <div className={styles["week"]}>
      {week.map((day) => {
        const isToday = day.day === controls.today;
        return (
          <article
            key={day.day}
            className={styles["weekDay"]}
            data-today={isToday || undefined}
            data-empty={day.workouts.length === 0 || undefined}
            data-drop={over === day.day || undefined}
            aria-label={format.dayLabel(day.day)}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(WORKOUT_TYPE)) {
                event.preventDefault();
                setOver(day.day);
              }
            }}
            onDragLeave={() => setOver((current) => (current === day.day ? null : current))}
            onDrop={(event) => (event.dataTransfer.types.includes(WORKOUT_TYPE) ? onDrop(event, day.day) : undefined)}
          >
            <header className={styles["dayHead"]}>
              <div className={styles["dayTop"]}>
                <h2 className={styles["dayHeading"]}>
                  <span className={styles["dayName"]}>
                    <span className={styles["weekday"]}>{format.weekday(day.day)}</span>
                    <span className={styles["dayNumber"]}>{format.dayNumber(day.day)}</span>
                  </span>
                </h2>
                <span className={styles["dayActions"]}>
                  <QuietLink icon="plus" label={`${format.dayLabel(day.day)}: ${t("addTo")}`} to={`/training/new?day=${day.day}`} />
                  <QuietLink icon="more" label={`${format.dayLabel(day.day)}: ${t("dayActions")}`} to={controls.href({ sheet: "day", date: day.day, id: null })} />
                </span>
              </div>
              {day.load.count > 0 && (
                <p className={styles["dayLoad"]}>
                  {fill(t(day.load.count === 1 ? "load.one" : "load.other"), { count: String(day.load.count) })}
                  {day.load.durationKnown
                    ? ` · ${format.duration(day.load.knownSeconds)}`
                    : day.load.knownSeconds > 0
                      ? ` · ${fill(t("at-least"), { value: format.duration(day.load.knownSeconds) })}`
                      : ""}
                </p>
              )}
            </header>
            {day.workouts.length === 0 ? (
              <p className={styles["muted"]}>{t("emptyDay")}</p>
            ) : (
              <ul className={styles["lines"]}>
                {day.workouts.map((w) => (
                  <SwipeRow
                    key={w.id}
                    className={styles["line"]}
                    onSwipeAway={() => duplicate(w)}
                    {...swipeOf("train.copy")}
                    data-selected={place.id === w.id || undefined}
                    draggable={w.locked !== true}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(WORKOUT_TYPE, w.id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                  >
                   <div className={styles["lineFace"]} data-swipe-face="">
                    <Link to={`/training/${w.id}`} className={styles["lineLink"]}>
                      <span className={styles["lineName"]}>{w.title}</span>
                      <span className={styles["lineMeta"]}>
                        {[format.sport(w.sport), w.startTime, w.durationSeconds === undefined ? null : format.duration(w.durationSeconds), w.locked === true ? t("locked") : null, changedHere(w) ? t("changedHere") : null]
                          .filter((part): part is string => part !== null && part !== undefined)
                          .join(" · ")}
                      </span>
                    </Link>
                    <QuietLink icon="more" label={`${w.title}: ${t("workoutActions")}`} to={controls.href({ sheet: "workout", id: w.id, date: day.day })} />
                   </div>
                  </SwipeRow>
                ))}
              </ul>
            )}
          </article>
        );
      })}
      <p className={styles["dragHint"]}>{t("dragHint")}</p>
    </div>
  );
}
