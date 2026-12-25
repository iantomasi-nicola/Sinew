import type { IsoDate } from "@sinew/domain";
import { buttonClassName, EmptyState, ErrorState, List, ListItem, Section, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "../icu/format";
import { ICU_CORE } from "../icu/messages-core";
import { fill } from "../pantry/format";
import { usePlanned } from "../training/useTraining";
import { TODAY_MESSAGES } from "./messages";
import { canStart, workoutSeconds, workoutsToday } from "./today";
import styles from "./Today.module.css";

const PLANNER_HREF = "/training";

/** The workouts planned for today, each with one button that opens the live screen on it. */
export function Workout({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const format = useFormat(ICU_CORE);
  const state = usePlanned(runtime);

  const planner = <Link className={buttonClassName("text")} to={PLANNER_HREF}>{t("td.planner")}</Link>;
  if (state.status === "loading") {
    return (
      <Section title={t("td.workout")}>
        <Skeleton height="9.25rem" />
      </Section>
    );
  }
  if (state.status === "failed") {
    return (
      <Section title={t("td.workout")}>
        <ErrorState title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }

  const workouts = workoutsToday(state.plan, today);
  return (
    <Section title={t("td.workout")} action={planner}>
      {workouts.length === 0 ? (
        <EmptyState title={t("td.noWorkout")} action={<Link className={buttonClassName("tonal")} to={PLANNER_HREF}>{t("td.openPlanner")}</Link>}>
          {t("td.noWorkoutBody")}
        </EmptyState>
      ) : (
        <List label={t("td.workout")}>
          {workouts.map((workout) => {
            const seconds = workoutSeconds(workout);
            return (
              <ListItem
                key={workout.id}
                title={workout.title}
                description={[workout.startTime, format.sport(workout.sport), canStart(workout) ? undefined : t("td.noScript")].filter((part) => part !== undefined && part !== "").join(" · ")}
                value={seconds === null ? t("td.unknownDuration") : format.duration(seconds)}
                action={
                  canStart(workout) ? (
                    <Link className={buttonClassName("tonal")} to={`/workout?planned=${workout.id}`} aria-label={fill(t("td.startAria"), { title: workout.title })}>
                      {t("td.start")}
                    </Link>
                  ) : (
                    <Link className={buttonClassName("tonal")} to={`/training?sheet=workout&id=${workout.id}`} aria-label={fill(t("td.openAria"), { title: workout.title })}>
                      {t("td.empty.open")}
                    </Link>
                  )
                }
              />
            );
          })}
        </List>
      )}
      {state.unreadable.length > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(state.unreadable.length) })}</p>}
    </Section>
  );
}
