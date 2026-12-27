import { type Activity, type SessionSet, type SyncedSession, type WorkoutSession, type WorkoutRecapModel } from "@sinew/domain";
import { Button, buttonClassName, EmptyState, ErrorState, Facts, List, ListItem, Metric, MetricGrid, PageHeader, ProvenanceBadge, Section, Skeleton, Snackbar } from "@sinew/ui";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { todayIso } from "../checkin/format";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../pantry/format";
import { useToday } from "../pantry/useKitchen";
import { ActivityForm } from "./ActivityForm";
import { EffortSection } from "./Effort";
import { SessionEditsNote } from "../icu/SessionOrigin";
import { SESSION_MESSAGES } from "../icu/session-messages";
import { originKey } from "../icu/sessionText";
import { useSessions } from "../icu/useSessions";
import { useTrainingFormat, type TrainingFormat } from "./format";
import print from "./Print.module.css";
import shared from "./Training.module.css";
import { recapFor } from "./recap";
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
  const sessions = useSessions(runtime);
  const today = useToday(runtime);
  const [params] = useSearchParams();
  const [notice, setNotice] = useState<{ readonly text: string; readonly undo: () => void } | null>(null);
  if (state.status === "loading" || sessions.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState retry title={format.fmt.t("loading.failed")}>{fill(format.fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const subject = recapFor(state, kind, id, ["title", "date", "duration", "sets", "volume", "distance", "pace", "heartRate", "elevation", "records"], locale);
  if (subject === null) {
    return (
      <>
        <PageHeader title={format.t("log.missing")} back={back(format)} />
        <EmptyState title={format.t("log.missing")}>{format.t("log.missingBody")}</EmptyState>
      </>
    );
  }
  const { session, activity, day, recap } = subject;
  const known = kind === "activity" && sessions.status === "ready" ? sessions.sessions.byId.get(id) : undefined;
  const title = session !== undefined ? (session.title ?? format.t("log.session")) : (known?.name ?? format.sport(activity?.sport ?? ""));
  // One that intervals.icu has, or had: its changes are kept field by field against what was imported.
  const imported = known !== undefined && originKey(known) !== null ? known : undefined;
  const when = day === undefined ? undefined : format.dateTime(day, activity?.startMinute);
  const editable = kind === "activity" && activity !== undefined && (activity.source === "manual" || imported !== undefined);
  return (
    <div className={print["paper"]}>
      {editable && params.get("sheet") === "edit" && <ActivityForm runtime={runtime} today={today} format={format} existing={activity} imported={imported} backTo={`/training/log/activity/${id}`} onSaved={(text, undo) => setNotice({ text, undo })} />}
      <PrintWords title={title} when={when ?? ""} made={fill(format.t("log.printMade"), { date: format.fmt.day(todayIso(runtime.data.ctx.now())) })} />
      <PageHeader
        title={title}
        subtitle={when}
        back={<span className={shared["noPrint"]}>{back(format)}</span>}
        action={
          <span className={shared["noPrint"]}>
            {editable && (
              <>
                <Link className={buttonClassName("tonal")} to={`/training/log/activity/${id}?sheet=edit`}>
                  {format.t("log.editLink")}
                </Link>{" "}
              </>
            )}
            <Link className={buttonClassName("tonal")} to={`/training/log/${kind}/${id}/share`}>
              {format.t("story.share")}
            </Link>{" "}
            <Button variant="text" onClick={() => window.print()}>
              {format.t("log.print")}
            </Button>
          </span>
        }
      />
      {!recap.ok ? <ErrorState title={format.t("log.recapFailed")}>{format.t("log.recapFailedBody")}</ErrorState> : <Body recap={recap.value} session={session} activity={activity} imported={imported} format={format} runtime={runtime} />}
      {notice !== null && (
        <Snackbar
          action={
            <Button
              variant="text"
              onClick={() => {
                notice.undo();
                setNotice(null);
              }}
            >
              {format.t("undo")}
            </Button>
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </div>
  );
}

/** The words of the running header on paper (`@page` cannot read the screen's language): set on the page while this one is open. */
function PrintWords({ title, when, made }: { readonly title: string; readonly when: string; readonly made: string }) {
  useEffect(() => {
    const root = document.documentElement.style;
    const words = { "--print-title": title, "--print-period": when, "--print-made": made };
    for (const [name, text] of Object.entries(words)) root.setProperty(name, JSON.stringify(text));
    return () => Object.keys(words).forEach((name) => root.removeProperty(name));
  }, [title, when, made]);
  return null;
}

function Body({ recap, session, activity, imported, format, runtime }: { readonly imported: SyncedSession | undefined; readonly recap: WorkoutRecapModel; readonly runtime: AppRuntime; readonly session: WorkoutSession | undefined; readonly activity: Activity | undefined; readonly format: TrainingFormat }) {
  const { t, tf } = format;
  const ts = useCatalog(SESSION_MESSAGES);
  const origin = imported === undefined ? null : originKey(imported);
  const badge = (provenance: "measured" | "derived" | "estimated") => <ProvenanceBadge provenance={provenance} label={t(`p.${provenance}`)} />;
  return (
    <div className={shared["stack"]}>
      <MetricGrid label={t("log.figures")}>
        {recap.duration !== undefined && <Metric label={t("log.time")} value={recap.duration.totalText} note={session === undefined ? undefined : badge("measured")} />}
        {recap.distance !== undefined && <Metric label={t("log.distance")} value={recap.distance.kmText} unit="km" note={badge("measured")} />}
        {recap.pace !== undefined && <Metric label={t("log.pace")} value={recap.pace.text} unit="/km" note={badge("derived")} />}
        {recap.heartRate !== undefined && <Metric label={t("log.heartRate")} value={recap.heartRate.text} unit="bpm" note={badge("measured")} />}
        {recap.volume !== undefined && <Metric label={t("log.volume")} value={recap.volume.text} unit="kg" note={badge("derived")} />}
      </MetricGrid>
      <Facts
        items={[
          ...(activity === undefined ? [] : [{ label: t("log.origin"), value: origin === null ? t(`log.source.${activity.source}`) : ts(origin) }]),
          ...(activity?.elevationGainMeters === undefined ? [] : [{ label: t("log.elevation"), value: `${format.fmt.number(activity.elevationGainMeters, 0)} m` }]),
          ...(activity?.energyKcal === undefined ? [] : [{ label: t("log.energy"), value: <>{`${format.fmt.number(activity.energyKcal, 0)} kcal `}{badge("estimated")}</> }]),
          ...(recap.duration?.activeText == null ? [] : [{ label: t("log.active"), value: recap.duration.activeText }]),
          ...(recap.duration?.pausedText == null ? [] : [{ label: t("log.paused"), value: recap.duration.pausedText }]),
          ...(recap.sets === undefined ? [] : [{ label: t("log.setsDone"), value: tf("log.sets", { done: String(recap.sets.done), total: String(recap.sets.total) }) }]),
          ...(recap.volume === undefined || recap.volume.uncountedSets === 0 ? [] : [{ label: t("log.uncounted"), value: String(recap.volume.uncountedSets) }]),
        ]}
      />
      {imported !== undefined && <SessionEditsNote session={imported} />}
      <div className={shared["noPrint"]}>
        <EffortSection runtime={runtime} session={session} activity={activity} format={format} />
      </div>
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
    </div>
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
