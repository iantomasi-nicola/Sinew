import { enduranceStats, exerciseSets, isEnduranceSport, STATS_WEEKS, strengthStats, type Activity, type IsoDate, type StatsWeeks, type WorkoutSession } from "@sinew/domain";
import { buttonClassName, List, ListItem, Metric, MetricGrid, ProvenanceBadge, Section, SegmentedControl } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import type { TrainingFormat } from "./format";
import shared from "./Training.module.css";

/** How many exercises the list shows: the totals above already count all of them. */
const TOP = 8;

const weeksOf = (text: string | null): StatsWeeks => STATS_WEEKS.find((w) => String(w) === text) ?? 4;

/** The pace is told only for the sports that are walked or run: for a bike or a swim a min/km pace would be a misleading number. */
const FOOT = new Set(["running", "run", "walking", "walk", "hiking", "hike", "trail"]);
const isFoot = (sport: string): boolean => FOOT.has(sport.trim().toLowerCase());

export type StatsProps = Readonly<{
  sessions: readonly WorkoutSession[];
  /** The activities of the log, one source per session already. */
  activities: readonly Activity[];
  nowMs: number;
  today: IsoDate;
  format: TrainingFormat;
}>;

/**
 * The statistics of the log over the last 1, 2, 4, 6 or 12 weeks (`?weeks=`, one period for both blocks): endurance (time, distance and
 * pace from the activities) and strength (sets, reps and volume from the finished live sessions), and the door to the exercises.
 */
export function TrainingStats({ sessions, activities, nowMs, today, format }: StatsProps) {
  const { t, tf } = format;
  const [params, setParams] = useSearchParams();
  const weeks = weeksOf(params.get("weeks"));
  const sets = useMemo(() => exerciseSets(sessions), [sessions]);
  const hasEndurance = useMemo(() => activities.some((a) => isEnduranceSport(a.sport)), [activities]);
  if (sets.length === 0 && !hasEndurance) return null;
  const choose = (value: string): void => {
    const next = new URLSearchParams(params);
    next.set("weeks", value);
    setParams(next, { replace: true });
  };
  const period = tf("stats.last", { count: String(weeks) });
  return (
    <>
      <Section title={t("stats.heading")} action={<Link className={buttonClassName("text")} to="/training/exercises">{t("ex.all")}</Link>}>
        <p className={shared["muted"]}>{t("stats.period")}</p>
        <SegmentedControl label={t("stats.period")} options={STATS_WEEKS.map((w) => ({ value: String(w), label: tf("stats.weeks", { count: String(w) }) }))} value={String(weeks)} onChange={choose} layout="row" />
      </Section>
      {hasEndurance && <EnduranceBlock activities={activities} weeks={weeks} today={today} period={period} format={format} />}
      {sets.length > 0 && <StrengthBlock sessions={sessions} weeks={weeks} nowMs={nowMs} period={period} format={format} />}
    </>
  );
}

function EnduranceBlock({ activities, weeks, today, period, format }: { readonly activities: readonly Activity[]; readonly weeks: StatsWeeks; readonly today: IsoDate; readonly period: string; readonly format: TrainingFormat }) {
  const { t, tf } = format;
  const stats = useMemo(() => enduranceStats(activities, weeks, today), [activities, weeks, today]);
  const { total } = stats;
  const missing = total.sessions - total.sessionsWithDistance;
  // One pace for the whole period only when every sport that has a distance is walked or run: a bike and a run have no common min/km.
  const withDistance = stats.sports.filter((s) => s.meters !== null);
  const footPace = withDistance.length > 0 && withDistance.every((s) => isFoot(s.sport)) ? total.paceSecondsPerKm : null;
  return (
    <Section title={t("stats.endurance")} meta={period}>
      <MetricGrid label={t("stats.endurance")}>
        <Metric label={t("log.sessions")} value={String(total.sessions)} />
        <Metric label={t("log.time")} value={total.sessions === 0 ? null : format.duration(total.seconds)} />
        <Metric label={t("log.distance")} value={total.meters === null ? null : format.distance(total.meters)} />
        <Metric label={t("log.pace")} value={footPace === null ? null : format.pace(footPace)} note={footPace === null ? undefined : <ProvenanceBadge provenance="derived" label={t("p.derived")} />} />
      </MetricGrid>
      {total.sessions > 0 && missing > 0 && total.sessionsWithDistance > 0 && <p className={shared["note"]}>{tf("stats.distanceOf", { with: String(total.sessionsWithDistance), all: String(total.sessions) })}</p>}
      {stats.sports.length > 1 && (
        <List label={t("stats.bySport")}>
          {stats.sports.map((s) => (
            <ListItem
              key={s.sport.toLowerCase()}
              title={format.sport(s.sport)}
              description={[tf(s.sessions === 1 ? "stats.sessions.one" : "stats.sessions.other", { count: String(s.sessions) }), format.duration(s.seconds), s.meters === null ? null : format.distance(s.meters)].filter((x) => x !== null).join(" · ")}
              {...(s.paceSecondsPerKm !== null && isFoot(s.sport) ? { value: format.pace(s.paceSecondsPerKm), valueNote: <ProvenanceBadge provenance="derived" label={t("p.derived")} /> } : {})}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

function StrengthBlock({ sessions, weeks, nowMs, period, format }: { readonly sessions: readonly WorkoutSession[]; readonly weeks: StatsWeeks; readonly nowMs: number; readonly period: string; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const sets = useMemo(() => exerciseSets(sessions), [sessions]);
  const stats = useMemo(() => strengthStats(sets, weeks, nowMs), [sets, weeks, nowMs]);
  return (
    <Section title={t("stats.title")} meta={period}>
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
