import { dismissedKeys, workoutRecapModel, type Activity, type SessionSet, type WorkoutSession, type WorkoutRecapModel } from "@sinew/domain";
import { buttonClassName, EmptyState, ErrorState, Facts, List, ListItem, Metric, MetricGrid, PageHeader, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { todayOf } from "../pantry/kitchen";
import { useTrainingFormat, type TrainingFormat } from "./format";
import shared from "./Training.module.css";
import { useLog } from "./useTraining";

/** `/training/log/session/:id` and `/training/log/activity/:id` — one thing that was done, in detail. */
export function LogDetail({ kind, id }: { readonly kind: "session" | "activity"; readonly id: string }) {
  return <WithRuntime>{(runtime) => <Detail runtime={runtime} kind={kind} id={id} />}</WithRuntime>;
}

function back(format: TrainingFormat) {
  return (
    <Link className={buttonClassName("text")} to="/training/log">
      {format.t("log.back")}
    </Link>
  );
}

function Detail({ runtime, kind, id }: { readonly runtime: AppRuntime; readonly kind: "session" | "activity"; readonly id: string }) {
  const format = useTrainingFormat();
  const { locale } = useLocale();
  const state = useLog(runtime);
  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.fmt.t("loading.failed")}>{fill(format.fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const session = kind === "session" ? state.sessions.find((s) => s.id === id) : undefined;
  const activity = kind === "activity" ? state.activities.find((a) => a.id === id) : undefined;
  if (session === undefined && activity === undefined) {
    return (
      <>
        <PageHeader title={format.t("log.missing")} back={back(format)} />
        <EmptyState title={format.t("log.missing")}>{format.t("log.missingBody")}</EmptyState>
      </>
    );
  }
  const style = { decimals: 1, decimalSeparator: locale === "it" ? ("," as const) : ("." as const) };
  const day = activity?.day ?? (session === undefined ? undefined : todayOf(session.startedAtMs));
  const recap = workoutRecapModel(
    { ...(session === undefined ? {} : { session }), ...(activity === undefined ? {} : { activity }) },
    { ...style, include: ["title", "date", "duration", "sets", "volume", "distance", "pace", "heartRate", "elevation", "records"], ...(day === undefined ? {} : { day }), records: state.records, dismissed: dismissedKeys(state.dismissed) },
  );
  const title = session !== undefined ? (session.title ?? format.t("log.session")) : format.sport(activity?.sport ?? "");
  return (
    <>
      <PageHeader title={title} subtitle={day === undefined ? undefined : format.dateTime(day, activity?.startMinute)} back={back(format)} />
      {!recap.ok ? <ErrorState title={format.t("log.recapFailed")}>{format.t("log.recapFailedBody")}</ErrorState> : <Body recap={recap.value} session={session} activity={activity} format={format} />}
    </>
  );
}

function Body({ recap, session, activity, format }: { readonly recap: WorkoutRecapModel; readonly session: WorkoutSession | undefined; readonly activity: Activity | undefined; readonly format: TrainingFormat }) {
  const { t, tf } = format;
  const badge = (provenance: "measured" | "derived" | "estimated") => <ProvenanceBadge provenance={provenance} label={t(`p.${provenance}`)} />;
  return (
    <>
      <MetricGrid label={t("log.figures")}>
        {recap.duration !== undefined && <Metric label={t("log.time")} value={recap.duration.totalText} note={session === undefined ? undefined : badge("measured")} />}
        {recap.distance !== undefined && <Metric label={t("log.distance")} value={recap.distance.kmText} unit="km" note={badge("measured")} />}
        {recap.pace !== undefined && <Metric label={t("log.pace")} value={recap.pace.text} unit="/km" note={badge("derived")} />}
        {recap.heartRate !== undefined && <Metric label={t("log.heartRate")} value={recap.heartRate.text} unit="bpm" note={badge("measured")} />}
        {recap.volume !== undefined && <Metric label={t("log.volume")} value={recap.volume.text} unit="kg" note={badge("derived")} />}
      </MetricGrid>
      <Facts
        items={[
          ...(activity === undefined ? [] : [{ label: t("log.origin"), value: t(`log.source.${activity.source}`) }]),
          ...(activity?.elevationGainMeters === undefined ? [] : [{ label: t("log.elevation"), value: `${format.fmt.number(activity.elevationGainMeters, 0)} m` }]),
          ...(activity?.energyKcal === undefined ? [] : [{ label: t("log.energy"), value: <>{`${format.fmt.number(activity.energyKcal, 0)} kcal `}{badge("estimated")}</> }]),
          ...(recap.duration?.activeText == null ? [] : [{ label: t("log.active"), value: recap.duration.activeText }]),
          ...(recap.duration?.pausedText == null ? [] : [{ label: t("log.paused"), value: recap.duration.pausedText }]),
          ...(recap.sets === undefined ? [] : [{ label: t("log.setsDone"), value: tf("log.sets", { done: String(recap.sets.done + recap.sets.partial), total: String(recap.sets.total) }) }]),
          ...(recap.volume === undefined || recap.volume.uncountedSets === 0 ? [] : [{ label: t("log.uncounted"), value: String(recap.volume.uncountedSets) }]),
        ]}
      />
      {recap.records !== undefined && (
        <Section title={t("log.records")}>
          <List label={t("log.records")}>
            {recap.records.map((r) => (
              <ListItem key={`${r.subject}:${r.kind}`} title={r.subject} description={tf("log.recordBefore", { previous: r.previousText })} value={r.text} valueNote={`+${r.improvementText}`} />
            ))}
          </List>
        </Section>
      )}
      {session !== undefined && session.sets.length > 0 && (
        <Section title={t("log.setsTitle")} meta={String(session.sets.length)}>
          <List label={t("log.setsTitle")}>
            {session.sets.map((set, index) => (
              <SetRow key={index} set={set} format={format} />
            ))}
          </List>
        </Section>
      )}
      {session !== undefined && session.closeReason === "stopped-early" && <p className={shared["note"]}>{t("log.stoppedEarly")}</p>}
    </>
  );
}

function SetRow({ set, format }: { readonly set: SessionSet; readonly format: TrainingFormat }) {
  const { t, fmt } = format;
  const r = set.result;
  const parts: string[] = [];
  if (r?.reps !== undefined) parts.push(`${fmt.number(r.reps, 0)} ${t("log.reps")}`);
  if (r?.loadKg !== undefined) parts.push(`${fmt.number(r.loadKg, 1)} kg`);
  if (r?.seconds !== undefined) parts.push(format.duration(r.seconds));
  if (r?.rir !== undefined) parts.push(`RIR ${fmt.number(r.rir, 0)}`);
  if (r?.rpe !== undefined) parts.push(`RPE ${fmt.number(r.rpe, 0)}`);
  const phase = set.phase;
  const name = phase.label ?? t(`log.phase.${phase.kind}`);
  const where = phase.setNumber !== undefined && phase.setCount !== undefined ? ` ${String(phase.setNumber)}/${String(phase.setCount)}` : "";
  return <ListItem title={`${name}${where}`} description={t(`log.outcome.${set.outcome}`)} value={parts.length === 0 ? undefined : parts.join(" · ")} muted={set.outcome === "skipped" || set.outcome === "not-done"} />;
}
