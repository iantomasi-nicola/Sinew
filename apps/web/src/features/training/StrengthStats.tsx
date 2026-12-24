import { exerciseSets, STATS_WEEKS, strengthStats, type StatsWeeks, type WorkoutSession } from "@sinew/domain";
import { buttonClassName, List, ListItem, Metric, MetricGrid, Section, SegmentedControl } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import type { TrainingFormat } from "./format";

/** How many exercises the list shows: the totals above already count all of them. */
const TOP = 8;

const weeksOf = (text: string | null): StatsWeeks => STATS_WEEKS.find((w) => String(w) === text) ?? 4;

/** The strength totals of the last 1, 2, 4, 6 or 12 weeks (`?weeks=`), from the finished live sessions, and the door to the exercises. */
export function StrengthStats({ sessions, nowMs, format }: { readonly sessions: readonly WorkoutSession[]; readonly nowMs: number; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const [params, setParams] = useSearchParams();
  const weeks = weeksOf(params.get("weeks"));
  const sets = useMemo(() => exerciseSets(sessions), [sessions]);
  const stats = useMemo(() => strengthStats(sets, weeks, nowMs), [sets, weeks, nowMs]);
  if (sets.length === 0) return null;
  const choose = (value: string): void => {
    const next = new URLSearchParams(params);
    next.set("weeks", value);
    setParams(next, { replace: true });
  };
  return (
    <Section title={t("stats.title")} action={<Link className={buttonClassName("text")} to="/training/exercises">{t("ex.all")}</Link>}>
      <SegmentedControl
        label={t("stats.period")}
        options={STATS_WEEKS.map((w) => ({ value: String(w), label: tf("stats.weeks", { count: String(w) }) }))}
        value={String(weeks)}
        onChange={choose}
        layout="fill"
      />
      <MetricGrid label={t("stats.title")}>
        <Metric label={t("log.sessions")} value={String(stats.sessions)} />
        <Metric label={t("stats.sets")} value={String(stats.sets)} />
        <Metric label={t("stats.reps")} value={stats.reps === null ? null : fmt.number(stats.reps, 0)} />
        <Metric label={t("log.volume")} value={stats.volumeKg === null ? null : fmt.number(stats.volumeKg, 0)} unit="kg" />
      </MetricGrid>
      {stats.exercises.length > 0 && (
        <List label={t("stats.byExercise")}>
          {stats.exercises.slice(0, TOP).map((e) => (
            <ListItem
              key={e.key}
              title={<Link to={`/training/exercises/${encodeURIComponent(e.key)}`}>{e.name}</Link>}
              description={tf("stats.sets.n", { sets: String(e.sets) })}
              value={e.volumeKg === null ? undefined : `${fmt.number(e.volumeKg, 0)} kg`}
            />
          ))}
        </List>
      )}
    </Section>
  );
}
