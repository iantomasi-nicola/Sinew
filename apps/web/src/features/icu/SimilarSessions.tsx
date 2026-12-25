import { similarSessions, type Activity, type SimilarSession } from "@sinew/domain";
import { EmptyState, LineChart, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { useParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { CONNECTED_MESSAGES } from "./connected-messages";
import { fill, useFormat, type Format } from "./format";
import styles from "./Connected.module.css";
import { paceText } from "./pace";
import { WithIcuData } from "./WithIcuData";
import { ICU_MESSAGES, type IcuKey } from "./messages";

const onFoot = (sport: string): boolean => /run|walk|hik/.test(sport.toLowerCase());

/** `/intervals/activities/:id/similar` — the chosen session next to the others of the same sport and size, from what was recorded. */
export function SimilarSessions() {
  const { id = "" } = useParams();
  const c = useCatalog(CONNECTED_MESSAGES);
  return (
    <WithIcuData>
      {({ activities }) => {
        const chosen = activities.find((a) => a.id === id);
        return (
          <>
            <PageHeader back={<BackLink to={`/intervals/activities/${id}`}>{c("sm.back")}</BackLink>} title={c("sm.title")} subtitle={c("sm.lead")} />
            {chosen === undefined ? <EmptyState title={c("ad.notFound")}>{c("sm.noDetail")}</EmptyState> : <Compare chosen={chosen} all={activities} />}
          </>
        );
      }}
    </WithIcuData>
  );
}

function Compare({ chosen, all }: { readonly chosen: Activity; readonly all: readonly Activity[] }) {
  const c = useCatalog(CONNECTED_MESSAGES);
  const format = useFormat(ICU_MESSAGES);
  const result = similarSessions(chosen, all);
  const foot = onFoot(chosen.sport);
  const size = result.basis === "distance" ? format.distance(chosen.distanceMeters ?? 0) : format.duration(chosen.durationSeconds);
  const criteria = fill(c(result.basis === "distance" ? "sm.criteria.distance" : "sm.criteria.duration"), { sport: format.sport(chosen.sport), percent: String(Math.round(result.tolerance * 100)), size });
  const others = result.sessions.length - 1;

  const speedText = (s: SimilarSession): string | null =>
    s.metersPerSecond === undefined ? null : foot ? `${paceText(1000 / s.metersPerSecond)} ${c("ad.unit.pace")}` : `${format.number(s.metersPerSecond * 3.6, 1)} ${c("ad.unit.kmh")}`;

  const byDay = (value: (s: SimilarSession) => number | null) => {
    const days = new Map<string, number | null>();
    for (const s of result.sessions) days.set(s.day, value(s));
    return [...days].map(([x, y]) => ({ x, y }));
  };
  const chart = (name: string, points: readonly { x: string; y: number | null }[], formatY: (v: number) => string) => {
    const known = points.filter((p) => p.y !== null).length;
    return (
      <Section title={name}>
      <LineChart
        label={fill(c("sm.chart.label"), { name, count: String(known) })}
        xHeader={c("sm.chart.x")}
        missingLabel={c("sm.chart.missing")}
        emptyLabel={c("sm.chart.empty")}
        loadingLabel={c("sm.chart.loading")}
        tableLabel={c("sm.chart.table")}
        hintLabel={c("sm.chart.hint")}
        formatX={(iso) => format.day(iso)}
        formatY={formatY}
        series={[{ id: "s", label: name, connectGaps: true, points: known < 2 ? [] : points }]}
      />
      </Section>
    );
  };

  return (
    <div className={styles["stack"]}>
      <Section title={c("sm.criteria")}>
        <p className={styles["note"]}>{criteria}</p>
        <p className={styles["note"]}>{c("sm.scope")}</p>
        {result.truncated && <p className={styles["note"]}>{fill(c("sm.truncated"), { n: String(result.sessions.length) })}</p>}
      </Section>
      {others === 0 ? (
        <EmptyState title={c("sm.empty")}>{c("sm.emptyBody")}</EmptyState>
      ) : (
        <>
          <div className={styles["charts"]}>
            {chart(c(foot ? "sm.chart.pace" : "sm.chart.speed"), byDay((s) => (s.metersPerSecond === undefined ? null : foot ? 1000 / s.metersPerSecond : s.metersPerSecond * 3.6)), foot ? paceText : (v) => format.number(v, 1))}
            {chart(c("sm.chart.hr"), byDay((s) => s.avgHeartRate ?? null), (v) => format.number(v, 0))}
          </div>
          <p className={styles["note"]}>{c("sm.chart.note")}</p>
          <Section title={c("sm.list")}>
            <List label={c("sm.list")}>
              {result.sessions.map((s) => (
                <ListItem key={s.id} title={format.day(s.day)} description={describe(s, format, c("ad.unit.bpm"), c("sm.this"))} {...(speedText(s) === null ? {} : { value: speedText(s) as string })} />
              ))}
            </List>
          </Section>
        </>
      )}
    </div>
  );
}

function describe(s: SimilarSession, format: Format<IcuKey>, bpm: string, thisOne: string): string {
  const parts = [format.duration(s.durationSeconds)];
  if (s.distanceMeters !== undefined) parts.push(format.distance(s.distanceMeters));
  if (s.avgHeartRate !== undefined) parts.push(`${format.number(s.avgHeartRate, 0)} ${bpm}`);
  if (s.isChosen) parts.push(thisOne);
  return parts.join(" · ");
}
