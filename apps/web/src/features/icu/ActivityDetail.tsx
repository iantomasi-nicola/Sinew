import { cleanHeartRate, downsample, seriesStats, splits, type Activity, type Series } from "@sinew/domain";
import { Button, buttonClassName, EmptyState, ErrorState, List, ListItem, Metric, MetricGrid, PageHeader, Section, Skeleton } from "@sinew/ui";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { CONNECTED_MESSAGES, type ConnectedKey } from "./connected-messages";
import { readCredentials } from "./credentials";
import { fill, useFormat, type Format } from "./format";
import { useIcuClient } from "./IcuClientContext";
import styles from "./Connected.module.css";
import { ICU_MESSAGES, type IcuKey } from "./messages";
import { paceText } from "./pace";
import { RouteMap } from "./RouteMap";
import { parseStreams, type ParsedStreams } from "./streams";
import { StreamChart } from "./StreamChart";
import { SessionEditsNote } from "./SessionOrigin";
import { SESSION_CATALOG, originKey, sessionTitle } from "./sessionText";
import { useSessions } from "./useSessions";
import { WithIcuData } from "./WithIcuData";

const CHART_POINTS = 240;
/** Below this speed the session is stopped: no pace is drawn (presentation only; nothing is derived from it). */
const STOPPED_BELOW_MPS = 0.5;

const onFoot = (sport: string): boolean => /run|walk|hik/.test(sport.toLowerCase());

/** `/intervals/activities/:id` — one session read second by second from intervals.icu (downloaded now, never stored). */
export function ActivityDetail() {
  const { id = "" } = useParams();
  const c = useCatalog(CONNECTED_MESSAGES);
  return (
    <WithIcuData>
      {({ activities }, runtime) => {
        const activity = activities.find((a) => a.id === id);
        return (
          <>
            <PageHeader back={<BackLink to="/intervals/activities">{c("ad.back")}</BackLink>} title={c("ad.title")} subtitle={c("ad.lead")} />
            {activity === undefined ? <EmptyState title={c("ad.notFound")}>{c("ad.notFoundBody")}</EmptyState> : <Detail runtime={runtime} activity={activity} />}
          </>
        );
      }}
    </WithIcuData>
  );
}

type Load =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly streams: ParsedStreams }
  | { readonly state: "failed"; readonly message: ConnectedKey | IcuKey };

function Detail({ runtime, activity }: { readonly runtime: AppRuntime; readonly activity: Activity }) {
  const c = useCatalog(CONNECTED_MESSAGES);
  const client = useIcuClient();
  const format = useFormat(ICU_MESSAGES);
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const externalId = activity.externalId;

  const run = useCallback(
    async (signal: AbortSignal) => {
      if (externalId === undefined) return;
      setLoad({ state: "loading" });
      if (navigator.onLine === false) return setLoad({ state: "failed", message: "ad.offline" });
      let credentials;
      try {
        credentials = await readCredentials(runtime.data.store);
      } catch {
        return setLoad({ state: "failed", message: "icu.error.storage" });
      }
      if (credentials === null) return setLoad({ state: "failed", message: "ad.noCredentials" });
      const answer = await client.streams(credentials, externalId, signal);
      if (signal.aborted) return;
      if (!answer.ok) return setLoad({ state: "failed", message: `icu.error.${answer.error.kind}` as IcuKey });
      const parsed = parseStreams(answer.value);
      setLoad(parsed.ok ? { state: "ready", streams: parsed.value } : { state: "failed", message: "ad.unreadable" });
    },
    [client, externalId, runtime],
  );
  useEffect(() => {
    const controller = new AbortController();
    void run(controller.signal);
    return () => controller.abort();
  }, [run, attempt]);

  const words = useFormat(SESSION_CATALOG);
  const shared = useSessions(runtime);
  if (shared.status === "loading") return <Skeleton height="12rem" />;
  const session = (shared.status === "ready" ? shared.sessions.byId.get(activity.id) : undefined) ?? { activity, edits: {} };
  const origin = originKey(session);
  const title = [sessionTitle(words, session), format.day(activity.day), ...(origin === null ? [] : [words.t(origin)])].join(" · ");
  return (
    <div className={styles["stack"]}>
      <p className={styles["note"]}>{title}</p>
      <SessionEditsNote session={session} />
      <div className={styles["linkRow"]}>
        <Link className={buttonClassName("tonal")} to={`/training/log/activity/${activity.id}?sheet=edit`}>
          {words.t("ss.edit")}
        </Link>
        <Link className={buttonClassName("tonal")} to={`/intervals/activities/${activity.id}/similar`}>
          {c("ad.similar.open")}
        </Link>
      </div>
      {externalId === undefined ? (
        <EmptyState title={c("ad.noRef")}>{c("ad.noRefBody")}</EmptyState>
      ) : load.state === "loading" ? (
        <Skeleton height="12rem" />
      ) : load.state === "failed" ? (
        <ErrorState title={isConnected(load.message) ? c(load.message) : format.t(load.message)}>
          <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>{c("ad.retry")}</Button>
        </ErrorState>
      ) : (
        <Streams activity={activity} streams={load.streams} format={format} />
      )}
    </div>
  );
}

const isConnected = (key: string): key is ConnectedKey => key.startsWith("ad.");

function lastKnown(series: Series | undefined): number | null {
  if (series === undefined) return null;
  for (let i = series.length - 1; i >= 0; i -= 1) {
    const v = series[i];
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

function Streams({ activity, streams, format }: { readonly activity: Activity; readonly streams: ParsedStreams; readonly format: Format<IcuKey> }) {
  const c = useCatalog(CONNECTED_MESSAGES);
  const foot = onFoot(activity.sport);
  const hr = streams.heartrate === undefined ? undefined : cleanHeartRate(streams.heartrate);
  const hrStats = hr === undefined ? null : seriesStats(hr);
  const totalDistance = lastKnown(streams.distance) ?? activity.distanceMeters ?? null;
  const totalTime = lastKnown(streams.time) ?? activity.durationSeconds;
  const avgSpeed = totalDistance !== null && totalDistance > 0 && totalTime > 0 ? totalDistance / totalTime : null;
  const km = splits(streams.time ?? [], streams.distance ?? []);
  const has = Object.values(streams).some((s) => s.length > 0);
  if (!has) return <EmptyState title={c("ad.empty")} />;

  const speed = streams.speed === undefined ? undefined : downsample(streams.speed, CHART_POINTS);
  const text = (key: ConnectedKey, values: Record<string, string>): string => fill(c(key), values);
  const chart = (name: ConnectedKey, series: Series | undefined, unit: string, show: (v: number) => string) => {
    if (series === undefined) return null;
    const small = downsample(series, CHART_POINTS);
    const known = small.filter((v): v is number => v !== null);
    const min = known.length === 0 ? 0 : known.reduce((a, b) => (b < a ? b : a));
    const max = known.length === 0 ? 0 : known.reduce((a, b) => (b > a ? b : a));
    const range = { min: show(min), max: show(max) };
    return <StreamChart key={name} name={c(name)} values={small} unit={unit} format={show} label={text("ad.chart.label", { name: c(name), ...range })} rangeText={text("ad.chart.range", range)} missing={c("ad.chart.missing")} />;
  };
  const whole = (v: number): string => format.number(v, 0);
  const paceSeries = speed?.map((v) => (v === null || v < STOPPED_BELOW_MPS ? null : 1000 / v));

  return (
    <>
      {streams.latitude !== undefined && streams.longitude !== undefined && <RouteMap latitude={streams.latitude} longitude={streams.longitude} />}
      <MetricGrid>
        <Metric label={c("ad.duration")} value={format.duration(totalTime)} />
        <Metric label={c("ad.distance")} value={totalDistance === null ? null : format.distance(totalDistance)} />
        {foot ? <Metric label={c("ad.pace")} value={avgSpeed === null ? null : paceText(1000 / avgSpeed)} unit={c("ad.unit.pace")} /> : <Metric label={c("ad.speed")} value={avgSpeed === null ? null : format.number(avgSpeed * 3.6, 1)} unit={c("ad.unit.kmh")} />}
        <Metric label={c("ad.hr")} value={hrStats === null ? null : whole(hrStats.mean)} unit={c("ad.unit.bpm")} note={hrStats === null ? undefined : `${c("ad.hrMax")} ${whole(hrStats.max)}`} />
      </MetricGrid>
      <div className={styles["charts"]}>
        {chart("ad.chart.hr", hr, c("ad.unit.bpm"), whole)}
        {foot ? chart("ad.chart.pace", paceSeries, c("ad.unit.pace"), paceText) : chart("ad.chart.speed", speed?.map((v) => (v === null ? null : v * 3.6)), c("ad.unit.kmh"), (v) => format.number(v, 1))}
        {chart("ad.chart.altitude", streams.altitude, c("ad.unit.m"), whole)}
        {chart("ad.chart.watts", streams.watts, c("ad.unit.w"), whole)}
        {chart("ad.chart.cadence", streams.cadence, c("ad.unit.rpm"), whole)}
      </div>
      {km.length > 0 && foot && (
        <Section title={c("ad.splits")}>
          <List label={c("ad.splits")}>
            {km.map((s) => (
              <ListItem key={s.index} title={s.partial ? text("ad.splits.partial", { meters: format.distance(s.meters) }) : text("ad.splits.km", { n: String(s.index) })} value={`${paceText(s.secondsPerKm)} ${c("ad.unit.pace")}`} />
            ))}
          </List>
          <p className={styles["note"]}>{c("ad.splits.note")}</p>
        </Section>
      )}
      <p className={styles["note"]}>{`${c("ad.sourceNote")} ${c("ad.chart.note")}`}</p>
    </>
  );
}
