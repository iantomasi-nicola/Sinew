import { pairWorkouts, type IsoDate } from "@sinew/domain";
import { buttonClassName, EmptyState, ErrorState, List, ListItem, QuietRow, Section, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "../icu/format";
import { ICU_CORE } from "../icu/messages-core";
import { fill } from "../pantry/format";
import { removeFrom, saveEffort } from "../training/actions";
import { EffortScale } from "../training/EffortScale";
import { EFFORTS, useEfforts } from "../training/load";
import { buildLog, doneOf } from "../training/log";
import { useLog, usePlanned } from "../training/useTraining";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import { canStart, workoutSeconds, workoutsToday } from "./today";
import styles from "./Today.module.css";

const PLANNER_HREF = "/training";
const LOG_HREF = "/training/log?sheet=add";

/** How hard a session done today was, one tap (SNW-5601): the same record the log's detail writes. While the efforts cannot be read nothing is offered. */
function DoneEffort({ runtime, id, label, caption }: { readonly runtime: AppRuntime; readonly id: string; readonly label: string; readonly caption: string }) {
  const efforts = useEfforts(runtime);
  if (efforts.status !== "ready") return null;
  const rpe = efforts.efforts.find((effort) => effort.id === id)?.rpe ?? null;
  const choose = (next: number | null): void => void (next === null ? removeFrom(runtime.data.ctx, EFFORTS, id) : saveEffort(runtime.data.ctx, { id, rpe: next }));
  return (
    <div className={styles["effortAsk"]}>
      <p className={styles["note"]} aria-hidden="true">
        {caption}
      </p>
      <EffortScale value={rpe} onChoose={choose} label={label} />
    </div>
  );
}

/**
 * The workouts planned for today, each with one button that opens the live screen on it. One already done says so and opens its record;
 * one done without Sinew is logged from here, with the form filled in from the plan.
 */
export function Workout({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const format = useFormat(ICU_CORE);
  const state = usePlanned(runtime);
  const log = useLog(runtime);
  const reserved = useReserved("workout");

  const planner = <Link className={buttonClassName("text")} to={PLANNER_HREF}>{t("td.planner")}</Link>;
  if (state.status === "loading") {
    return (
      <Section title={t("td.workout")}>
        <div className={styles["workoutRoom"]} style={reserved.room} aria-busy="true">
          <Skeleton height="100%" />
        </div>
      </Section>
    );
  }
  if (state.status === "failed") {
    return (
      <Section title={t("td.workout")}>
        <ErrorState retry title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }

  const workouts = workoutsToday(state.plan, today);
  // A log that cannot be read (or is still loading) marks nothing as done: the plan stays usable.
  const finished = log.status === "ready" ? buildLog(log.sessions, log.activities).entries.filter((entry) => entry.day === today) : [];
  const done = new Map(pairWorkouts(workouts, finished.map(doneOf)).pairs.map((pair) => [pair.planned.id, pair.done?.entry]));
  const open = workouts.find((workout) => done.get(workout.id) === undefined);
  return (
    <Section title={t("td.workout")} action={planner}>
      <div ref={reserved.ref}>
      {workouts.length === 0 ? (
        <EmptyState title={t("td.noWorkout")} action={
            <div className={styles["actions"]}>
              <Link className={buttonClassName("tonal")} to={PLANNER_HREF}>{t("td.openPlanner")}</Link>
              <Link className={buttonClassName("tonal")} to={LOG_HREF}>{t("td.logWorkout")}</Link>
            </div>
          }
        >
          {t("td.noWorkoutBody")}
        </EmptyState>
      ) : (
        <List plain label={t("td.workout")}>
          {workouts.map((workout) => {
            const entry = done.get(workout.id);
            const seconds = entry === undefined ? workoutSeconds(workout) : entry.seconds;
            return (
              <ListItem
                key={workout.id}
                title={entry === undefined ? workout.title : <Link to={`/training/log/${entry.kind}/${entry.id}`}>{workout.title}</Link>}
                description={[entry === undefined ? workout.startTime : t("td.workoutDone"), format.sport(workout.sport), entry !== undefined || canStart(workout) ? undefined : t("td.noScript")].filter((part) => part !== undefined && part !== "").join(" · ")}
                value={seconds === null ? t("td.unknownDuration") : format.duration(seconds)}
                action={
                  entry !== undefined ? undefined : canStart(workout) ? (
                    <Link className={buttonClassName("tonal")} to={`/workout?planned=${workout.id}`} aria-label={fill(t("td.startAria"), { title: workout.title })}>
                      {t("td.start")}
                    </Link>
                  ) : (
                    <Link className={buttonClassName("tonal")} to={`/training?sheet=workout&id=${workout.id}`} aria-label={fill(t("td.openAria"), { title: workout.title })}>
                      {t("td.empty.open")}
                    </Link>
                  )
                }
              >
                {entry !== undefined ? <DoneEffort runtime={runtime} id={entry.id} label={fill(t("td.effortAria"), { title: workout.title })} caption={t("td.effort")} /> : undefined}
                {workout === open ? (
                  <QuietRow>
                    <Link to={`${LOG_HREF}&planned=${workout.id}`}>{t("td.logWorkout")}</Link>
                  </QuietRow>
                ) : undefined}
              </ListItem>
            );
          })}
        </List>
      )}
      </div>
      {state.unreadable.length > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(state.unreadable.length) })}</p>}
    </Section>
  );
}
