import { addDays, type SyncedSession } from "@sinew/domain";
import { ConnectedDoors } from "../icu/ConnectedDoors";
import { SESSION_MESSAGES } from "../icu/session-messages";
import { originKey } from "../icu/sessionText";
import { useSessions } from "../icu/useSessions";
import { Button, buttonClassName, EmptyState, ErrorState, List, ListItem, Metric, MetricGrid, PageHeader, Section, Select, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { mondayOf } from "../mealplan/mealplan";
import { fill } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { useToday } from "../pantry/useKitchen";
import { ActivityForm, type FormProps } from "./ActivityForm";
import { useTrainingFormat, type TrainingFormat } from "./format";
import { LoadSection } from "./LoadSection";
import { loadSessions, useEfforts } from "./load";
import { buildLog, entriesCsv, filterEntries, sportsOf, weekSummary, type Entry } from "./log";
import { downloadFile } from "./storyCanvas";
import { TrainingStats } from "./Stats";
import shared from "./Training.module.css";
import styles from "./Log.module.css";
import { useLog, usePlanned } from "./useTraining";

/** `/training/log` — what was done: finished live sessions and activities of every source, one list, newest first. */
export function Log() {
  return <WithRuntime>{(runtime) => <LogScreen runtime={runtime} />}</WithRuntime>;
}

/** How many entries show before «show more»: the log can be years long. */
const PAGE = 40;

/** The periods of the filter, in days back from today. */
const PERIODS = [7, 30, 90, 365] as const;

type Notice = { readonly text: string; readonly undo?: () => void };

function LogScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useTrainingFormat();
  const { t, fmt } = format;
  const today = useToday(runtime);
  const state = useLog(runtime);
  const effort = useEfforts(runtime);
  const synced = useSessions(runtime);
  const [params, setParams] = useSearchParams();
  const [shown, setShown] = useState(PAGE);
  const [notice, setNotice] = useState<Notice | null>(null);
  const model = useMemo(() => (state.status === "ready" ? buildLog(state.sessions, state.activities) : null), [state]);
  const loads = useMemo(() => (state.status === "ready" && effort.status === "ready" ? loadSessions(state.sessions, state.activities, effort.efforts) : null), [state, effort]);

  if (state.status === "loading" || effort.status === "loading" || synced.status === "loading" || model === null) return <Skeleton />;
  if (state.status === "failed" || effort.status === "failed") {
    const message = state.status === "failed" ? state.message : effort.status === "failed" ? effort.message : "";
    return <ErrorState retry title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message })}</ErrorState>;
  }

  const week = weekSummary(model, mondayOf(today));
  const sports = sportsOf(model.entries);
  const sportParam = params.get("sport");
  const sport = sportParam === "live" ? (sports.live ? "live" : null) : sportParam !== null && sports.activities.includes(sportParam) ? sportParam : null;
  const periodDays = PERIODS.find((n) => String(n) === params.get("period")) ?? null;
  const visible = filterEntries(model.entries, { sport, since: periodDays === null ? null : addDays(today, -periodDays) });
  const choose = (key: "sport" | "period", value: string): void =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === "") next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  const adding = params.get("sheet") === "add";
  const problems: Problem[] = [...state.unreadable, ...effort.unreadable].map((row) => ({ kind: "unreadable", row }));

  return (
    <>
      <PageHeader
        title={t("log.title")}
        subtitle={t("log.lead")}
        action={
          <Link className={buttonClassName("filled")} to="/training/log?sheet=add">
            {t("log.add")}
          </Link>
        }
      />
      {adding && <AddSheet runtime={runtime} today={today} format={format} planned={params.get("planned")} onSaved={(text, undo) => setNotice({ text, undo })} />}
      <Section title={t("log.thisWeek")}>
        <MetricGrid label={t("log.thisWeek")}>
          <Metric label={t("log.sessions")} value={String(week.sessions)} />
          <Metric label={t("log.time")} value={week.sessions === 0 ? null : format.duration(week.seconds)} />
          <Metric label={t("log.distance")} value={week.meters === null ? null : format.distance(week.meters)} />
        </MetricGrid>
      </Section>
      {loads !== null && <LoadSection sessions={loads} today={today} format={format} />}
      <TrainingStats sessions={state.sessions} activities={model.kept} nowMs={Date.now()} today={today} format={format} />
      <ConnectedDoors />
      {model.entries.length === 0 ? (
        <EmptyState title={t("log.empty")}>{t("log.emptyBody")}</EmptyState>
      ) : (
        <Section title={t("log.title")} meta={String(visible.length)}>
          <div className={styles["filters"]}>
            <label className={shared["selectRow"]}>
              {t("log.filter.sport")}
              <Select value={sport ?? ""} onChange={(event) => choose("sport", event.target.value)}>
                <option value="">{t("log.filter.all")}</option>
                {sports.live && <option value="live">{t("log.live")}</option>}
                {sports.activities.map((name) => (
                  <option key={name} value={name}>
                    {format.sport(name)}
                  </option>
                ))}
              </Select>
            </label>
            <label className={shared["selectRow"]}>
              {t("log.filter.period")}
              <Select value={periodDays === null ? "" : String(periodDays)} onChange={(event) => choose("period", event.target.value)}>
                <option value="">{t("log.filter.always")}</option>
                {PERIODS.map((n) => (
                  <option key={n} value={String(n)}>
                    {fill(t("log.filter.days"), { count: String(n) })}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          {visible.length === 0 ? (
            <p className={shared["note"]}>{t("log.filter.none")}</p>
          ) : (
            <>
              <List label={t("log.title")}>
                {visible.slice(0, shown).map((entry) => (
                  <EntryRow key={`${entry.kind}:${entry.id}`} entry={entry} synced={synced.status === "ready" ? synced.sessions.byId.get(entry.id) : undefined} format={format} />
                ))}
              </List>
              <div className={styles["more"]}>
                {visible.length > shown && (
                  <Button variant="tonal" onClick={() => setShown((n) => n + PAGE)}>
                    {t("log.more")}
                  </Button>
                )}
                <Button variant="text" onClick={() => downloadFile(new File([entriesCsv(visible)], "sinew-training-log.csv", { type: "text/csv" }))}>
                  {t("log.export")}
                </Button>
              </div>
            </>
          )}
        </Section>
      )}
      {model.hidden > 0 && <p className={shared["note"]}>{fill(t(model.hidden === 1 ? "log.hidden.one" : "log.hidden.other"), { count: String(model.hidden) })}</p>}
      <Problems problems={problems} foods={new Map()} />
      {notice !== null && (
        <Snackbar
          action={
            notice.undo === undefined ? undefined : (
              <Button
                variant="text"
                onClick={() => {
                  notice.undo?.();
                  setNotice(null);
                }}
              >
                {t("undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}

function EntryRow({ entry, synced, format }: { readonly synced: SyncedSession | undefined; readonly entry: Entry; readonly format: TrainingFormat }) {
  const { t, tf } = format;
  const ts = useCatalog(SESSION_MESSAGES);
  const origin = synced === undefined ? null : originKey(synced);
  const to = `/training/log/${entry.kind}/${entry.id}`;
  if (entry.kind === "session") {
    return (
      <ListItem
        title={
          <Link to={to}>
            {entry.title ?? t("log.session")}
          </Link>
        }
        description={[format.dateTime(entry.day), t("log.live")].join(" · ")}
        value={format.duration(entry.seconds)}
        valueNote={entry.setsTotal > 0 ? tf("log.sets", { done: String(entry.setsDone), total: String(entry.setsTotal) }) : undefined}
      />
    );
  }
  return (
    <ListItem
      title={
        <Link to={to}>
          {format.sport(entry.sport)}
        </Link>
      }
      description={[format.dateTime(entry.day, entry.minute < 0 ? undefined : entry.minute), origin === null ? t(`log.source.${entry.source}`) : ts(origin)].join(" · ")}
      value={format.duration(entry.seconds)}
      valueNote={entry.meters === undefined ? t("log.noDistance") : format.distance(entry.meters)}
    />
  );
}

/** `?sheet=add&planned=<id>`: the form waits for the plan, so that it opens already filled in from the workout that was done. */
function AddSheet({ planned, ...props }: FormProps & { readonly planned: string | null }) {
  const plan = usePlanned(props.runtime);
  if (planned !== null && plan.status === "loading") return null;
  return <ActivityForm {...props} from={plan.status === "ready" ? plan.plan.find((workout) => workout.id === planned) : undefined} />;
}
