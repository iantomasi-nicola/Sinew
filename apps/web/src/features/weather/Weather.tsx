import { plannedWorkoutFromData } from "@sinew/data";
import { sessionWeather, type ForecastHour, type IsoDate, type PlannedWorkout, type SessionWeather } from "@sinew/domain";
import { BarChart, Button, buttonClassName, EmptyState, ErrorState, List, ListItem, Metric, MetricGrid, PageHeader, Section, Skeleton } from "@sinew/ui";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import type { WeatherErrorKind } from "./client";
import { readPlace, type Place } from "./place";
import { WEATHER_MESSAGES, type WeatherKey } from "./messages";
import { useWeatherClient } from "./WeatherClientContext";
import styles from "./Weather.module.css";

const OUTDOOR = new Set(["running", "cycling", "walking", "hiking"]);
const BCP47 = { it: "it-IT", en: "en-GB" } as const;
const fillText = (text: string, values: Readonly<Record<string, string>>): string => text.replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) => values[name] ?? whole);

type Load =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly hours: readonly ForecastHour[] }
  | { readonly state: "failed"; readonly message: WeatherKey };

/** `/weather` — the forecast of the chosen place, one day at a time, and what it means for the outdoor workouts of that day. */
export function Weather() {
  const t = useCatalog(WEATHER_MESSAGES);
  return (
    <>
      <PageHeader
        back={<BackLink to="/training">{t("wx.back")}</BackLink>}
        title={t("wx.title")}
        subtitle={t("wx.lead")}
        action={
          <Link className={buttonClassName("tonal")} to="/weather/place">
            {t("wx.changePlace")}
          </Link>
        }
      />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(WEATHER_MESSAGES);
  const place = useMemo(() => readPlace(), []);
  if (place === null) {
    return (
      <EmptyState title={t("wx.noPlace")} action={<Link className={buttonClassName("filled")} to="/weather/place">{t("wx.noPlaceAction")}</Link>}>
        {t("wx.noPlaceBody")}
      </EmptyState>
    );
  }
  return <Forecast runtime={runtime} place={place} />;
}

function Forecast({ runtime, place }: { readonly runtime: AppRuntime; readonly place: Place }) {
  const t = useCatalog(WEATHER_MESSAGES);
  const { locale } = useLocale();
  const client = useWeatherClient();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [params] = useSearchParams();
  const planned = useCollection(runtime, "planned_workouts");

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ state: "loading" });
    if (navigator.onLine === false) {
      setLoad({ state: "failed", message: "wx.offline" });
      return;
    }
    void client.forecast(place.latitude, place.longitude, controller.signal).then((answer) => {
      if (controller.signal.aborted) return;
      setLoad(answer.ok ? { state: "ready", hours: answer.value } : { state: "failed", message: `wx.error.${answer.error.kind satisfies WeatherErrorKind}` as WeatherKey });
    });
    return () => controller.abort();
  }, [client, place, attempt]);

  const tag = BCP47[locale];
  const number = (v: number, digits = 0): string => numberFormat(tag, { maximumFractionDigits: digits }).format(v);
  const dayText = (iso: string, long = false): string => dateTimeFormat(tag, { weekday: "short", day: "numeric", ...(long ? { month: "long" } : {}), timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

  const days = useMemo(() => (load.state === "ready" ? [...new Set(load.hours.map((h) => h.time.slice(0, 10)))] : []), [load]);

  if (load.state === "loading") return <Skeleton height="14rem" />;
  if (load.state === "failed") {
    return (
      <ErrorState title={t(load.message)}>
        <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>{t("wx.retry")}</Button>
      </ErrorState>
    );
  }
  const requested = params.get("day");
  const day = (requested !== null && days.includes(requested) ? requested : days[0]) as IsoDate | undefined;
  if (day === undefined) return <EmptyState title={t("wx.noCover")} />;

  const hoursOfDay = load.hours.filter((h) => h.time.startsWith(day));
  const whole = sessionWeather(load.hours, day, 0, 86_400);
  const rows: PlannedWorkout[] = [];
  if (planned.status === "ready") {
    for (const record of planned.records) {
      const made = plannedWorkoutFromData(record.data);
      if (made.ok && made.value.day === day && OUTDOOR.has(made.value.sport)) rows.push(made.value);
    }
  }
  rows.sort((a, b) => (a.startTime ?? "") .localeCompare(b.startTime ?? ""));
  const peak = hoursOfDay.reduce((m, h) => (h.rainMm !== null && h.rainMm > m ? h.rainMm : m), 0);

  const describe = (w: SessionWeather | null, windowed: boolean): string => {
    if (w === null) return t("wx.noCover");
    const parts: string[] = [];
    if (w.temperatureC !== null) {
      const lo = number(w.temperatureC.min);
      const hi = number(w.temperatureC.max);
      parts.push(lo === hi ? fillText(t("wx.session.tempOne"), { value: lo }) : fillText(t("wx.session.temp"), { min: lo, max: hi }));
    }
    if (w.rain !== null) {
      const label = t(`wx.rain.${w.rain}` as WeatherKey);
      if (w.rain === "dry" || w.rainTotalMm === null) parts.push(label);
      else parts.push(w.rainProbabilityMax === null ? fillText(t("wx.session.rainNoProb"), { class: label, mm: number(w.rainTotalMm, 1) }) : fillText(t("wx.session.rain"), { class: label, prob: number(w.rainProbabilityMax), mm: number(w.rainTotalMm, 1) }));
    }
    if (w.windMaxKmh !== null) parts.push(fillText(t("wx.session.wind"), { kmh: number(w.windMaxKmh) }));
    return parts.join(" · ") + (windowed ? "" : "");
  };
  const forWorkout = (w: PlannedWorkout): { readonly text: string; readonly note: string | null } => {
    if (w.startTime === undefined) return { text: describe(whole, false), note: t("wx.noTime") };
    const [hh = "0", mm = "0"] = w.startTime.split(":");
    const start = Number(hh) * 60 + Number(mm);
    const seconds = w.durationSeconds ?? 60;
    return { text: describe(sessionWeather(load.hours, day, start, seconds), true), note: w.durationSeconds === undefined ? t("wx.noDuration") : null };
  };

  return (
    <div className={styles["stack"]}>
      <p className={styles["note"]}>{`${t("wx.place")}: ${place.name}`}</p>
      <nav className={styles["days"]} aria-label={t("wx.day")}>
        {days.map((d, i) => (
          <Link key={d} className={buttonClassName(d === day ? "filled" : "tonal")} to={`/weather?day=${d}`} replace aria-current={d === day ? "page" : undefined}>
            {i === 0 ? t("wx.today") : dayText(d)}
          </Link>
        ))}
      </nav>
      <MetricGrid label={dayText(day, true)}>
        <Metric label={t("wx.temp")} value={whole?.temperatureC == null ? null : `${number(whole.temperatureC.min)}–${number(whole.temperatureC.max)}`} unit={t("wx.unit.c")} />
        <Metric label={t("wx.apparent")} value={whole?.apparentC == null ? null : `${number(whole.apparentC.min)}–${number(whole.apparentC.max)}`} unit={t("wx.unit.c")} />
        <Metric label={t("wx.rainProb")} value={whole?.rainProbabilityMax == null ? null : number(whole.rainProbabilityMax)} unit={t("wx.unit.pct")} note={whole?.rainTotalMm == null ? undefined : `${t("wx.rainTotal")} ${number(whole.rainTotalMm, 1)} ${t("wx.unit.mm")}`} />
        <Metric label={t("wx.wind")} value={whole?.windMaxKmh == null ? null : number(whole.windMaxKmh)} unit={t("wx.unit.kmh")} note={whole?.gustMaxKmh == null ? undefined : `${t("wx.gust")} ${number(whole.gustMaxKmh)}`} />
      </MetricGrid>
      <Section title={t("wx.chart.title")}>
        {peak === 0 ? <p className={styles["note"]}>{t("wx.chart.dry")}</p> : <BarChart
          bars={hoursOfDay.map((h) => ({ label: h.time.slice(11, 13), value: h.rainMm }))}
          label={fillText(t("wx.chart.label"), { day: dayText(day, true), max: number(peak, 1) })}
          headers={{ category: t("wx.chart.hour"), value: t("wx.chart.value") }}
          missingLabel="–"
          loadingLabel={t("wx.loading")}
          tableLabel={t("wx.chart.table")}
          hintLabel={t("wx.chart.hint")}
          emptyLabel={t("wx.noCover")}
          formatValue={(v) => number(v, 1)}
        />}
      </Section>
      <Section title={t("wx.sessions")}>
        {rows.length === 0 ? (
          <p className={styles["note"]}>{t("wx.noSessions")}</p>
        ) : (
          <List label={t("wx.sessions")}>
            {rows.map((w) => {
              const info = forWorkout(w);
              return <ListItem key={w.id} title={w.title} description={[w.startTime, info.text, info.note].filter((x): x is string => x !== undefined && x !== null && x !== "").join(" · ")} />;
            })}
          </List>
        )}
      </Section>
      <p className={styles["note"]}>{t("wx.attribution")}</p>
      <p className={styles["note"]}>{t("wx.privacy")}</p>
    </div>
  );
}
