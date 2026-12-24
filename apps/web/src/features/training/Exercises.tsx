import { exerciseBests, exerciseLibrary, exerciseSessions, exerciseSets, isValidRule, suggestProgression, type ExerciseSet, type ExerciseSession, type ProgressionRule, type Suggestion, DEFAULT_PROGRESSION } from "@sinew/domain";
import { buttonClassName, EmptyState, ErrorState, Field, List, ListItem, PageHeader, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { fill } from "../pantry/format";
import { todayOf } from "../pantry/kitchen";
import { parseNumber } from "./editor";
import { useTrainingFormat, type TrainingFormat } from "./format";
import shared from "./Training.module.css";
import type { TrainingKey } from "./messages";
import { useLog } from "./useTraining";

/** `/training/exercises` — every exercise ever done, and `/training/exercises/:key` — its history, bests and what to do next time. */
export function Exercises({ exerciseKey }: { readonly exerciseKey: string | null }) {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} exerciseKey={exerciseKey} />}</WithRuntime>;
}

/** How many sessions of history show before the rest: an exercise can be years long. */
const HISTORY = 12;

function Screen({ runtime, exerciseKey }: { readonly runtime: AppRuntime; readonly exerciseKey: string | null }) {
  const format = useTrainingFormat();
  const state = useLog(runtime);
  const sets = useMemo(() => (state.status === "ready" ? exerciseSets(state.sessions) : []), [state]);
  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.fmt.t("loading.failed")}>{fill(format.fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  return exerciseKey === null ? <Library sets={sets} format={format} /> : <Detail sets={sets} exerciseKey={exerciseKey} format={format} />;
}

const back = (format: TrainingFormat, to: string, label: TrainingKey) => (
  <Link className={buttonClassName("text")} to={to}>
    {format.t(label)}
  </Link>
);

function Library({ sets, format }: { readonly sets: readonly ExerciseSet[]; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const library = exerciseLibrary(sets);
  return (
    <>
      <PageHeader title={t("ex.title")} subtitle={t("ex.lead")} back={back(format, "/training/log", "log.back")} />
      {library.length === 0 ? (
        <EmptyState title={t("ex.empty")}>{t("ex.emptyBody")}</EmptyState>
      ) : (
        <Section title={t("ex.title")} meta={String(library.length)}>
          <List label={t("ex.title")}>
            {library.map((e) => (
              <ListItem
                key={e.key}
                title={<Link to={`/training/exercises/${encodeURIComponent(e.key)}`}>{e.name}</Link>}
                description={tf("ex.counts", { sessions: String(e.sessions), sets: String(e.sets) })}
                value={fmt.day(todayOf(e.lastAtMs))}
              />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}

/** The rule's three numbers come from the URL (a route is its own state); a missing or invalid one falls back to the default. */
function ruleFrom(params: URLSearchParams): { readonly rule: ProgressionRule; readonly valid: boolean } {
  const read = (name: string, fallback: number): number => parseNumber(params.get(name) ?? "") ?? fallback;
  const rule: ProgressionRule = { repMin: read("min", DEFAULT_PROGRESSION.repMin), repMax: read("max", DEFAULT_PROGRESSION.repMax), stepKg: read("step", DEFAULT_PROGRESSION.stepKg) };
  return { rule, valid: isValidRule(rule) };
}

function Detail({ sets, exerciseKey, format }: { readonly sets: readonly ExerciseSet[]; readonly exerciseKey: string; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const [params, setParams] = useSearchParams();
  const sessions = exerciseSessions(sets, exerciseKey);
  const bests = exerciseBests(sets, exerciseKey);
  const { rule, valid } = ruleFrom(params);
  const name = sessions[0]?.top.name ?? exerciseKey;
  if (sessions.length === 0) {
    return (
      <>
        <PageHeader title={t("ex.missing")} back={back(format, "/training/exercises", "ex.back")} />
        <EmptyState title={t("ex.missing")}>{t("ex.missingBody")}</EmptyState>
      </>
    );
  }
  const change = (field: "min" | "max" | "step", value: string): void => {
    const next = new URLSearchParams(params);
    next.set(field, value);
    setParams(next, { replace: true });
  };
  const badge = <ProvenanceBadge provenance="measured" label={t("p.measured")} />;
  const setText = (s: ExerciseSet): string => {
    const parts: string[] = [];
    if (s.reps !== undefined) parts.push(`${fmt.number(s.reps, 0)} ${t("log.reps")}`);
    if (s.seconds !== undefined && s.reps === undefined) parts.push(format.duration(s.seconds));
    if (s.loadKg !== undefined) parts.push(`${fmt.number(s.loadKg, 1)} kg`);
    return parts.join(" × ");
  };
  return (
    <>
      <PageHeader title={name} subtitle={tf("ex.counts", { sessions: String(sessions.length), sets: String(sessions.reduce((n, s) => n + s.sets.length, 0)) })} back={back(format, "/training/exercises", "ex.back")} />
      <Section title={t("ex.bests")}>
        <List label={t("ex.bests")}>
          {bests.heaviest !== null && <ListItem title={t("ex.best.heaviest")} description={fmt.day(todayOf(bests.heaviest.atMs))} value={setText(bests.heaviest)} valueNote={badge} />}
          {bests.mostReps !== null && <ListItem title={t("ex.best.reps")} description={fmt.day(todayOf(bests.mostReps.atMs))} value={setText(bests.mostReps)} valueNote={badge} />}
          {bests.longestHold !== null && <ListItem title={t("ex.best.hold")} description={fmt.day(todayOf(bests.longestHold.atMs))} value={setText(bests.longestHold)} valueNote={badge} />}
        </List>
      </Section>
      <Section title={t("ex.next")} description={t("ex.nextLead")}>
        <div className={shared["pair"]}>
          <Field label={t("ex.repMin")} value={params.get("min") ?? String(DEFAULT_PROGRESSION.repMin)} inputMode="numeric" onChange={(e) => change("min", e.target.value)} />
          <Field label={t("ex.repMax")} value={params.get("max") ?? String(DEFAULT_PROGRESSION.repMax)} inputMode="numeric" onChange={(e) => change("max", e.target.value)} />
        </div>
        <Field label={t("ex.step")} value={params.get("step") ?? String(DEFAULT_PROGRESSION.stepKg)} inputMode="decimal" hint={t("ex.stepHint")} onChange={(e) => change("step", e.target.value)} />
        {valid ? <SuggestionText suggestion={suggestProgression(sessions[0], rule)} format={format} /> : <p className={shared["error"]} role="alert">{t("ex.badRule")}</p>}
      </Section>
      <Section title={t("ex.history")} meta={String(sessions.length)}>
        <List label={t("ex.history")}>
          {sessions.slice(0, HISTORY).map((s) => (
            <HistoryRow key={s.sessionId} session={s} format={format} setText={setText} />
          ))}
        </List>
      </Section>
    </>
  );
}

function SuggestionText({ suggestion, format }: { readonly suggestion: Suggestion; readonly format: TrainingFormat }) {
  const { t, tf, fmt } = format;
  const kg = (value: number | null): string => (value === null ? "" : ` · ${fmt.number(value, 1)} kg`);
  let title: string;
  let body: string;
  switch (suggestion.kind) {
    case "no-data":
      title = t("ex.s.none");
      body = t("ex.s.noneBody");
      break;
    case "increase-load":
      title = tf("ex.s.increase", { from: fmt.number(suggestion.fromKg, 1), to: fmt.number(suggestion.toKg, 1) });
      body = tf("ex.s.increaseBody", { reps: String(suggestion.reps) });
      break;
    case "add-reps":
      title = tf("ex.s.reps", { reps: String(suggestion.reps) }) + kg(suggestion.loadKg);
      body = t("ex.s.repsBody");
      break;
    case "repeat":
      title = tf("ex.s.repeat", { reps: String(suggestion.reps) }) + kg(suggestion.loadKg);
      body = t(suggestion.reason === "limit-set" ? "ex.s.limitBody" : "ex.s.stepBody");
      break;
  }
  return (
    <List label={t("ex.next")}>
      <ListItem title={title} description={body} valueNote={suggestion.kind === "no-data" ? undefined : <ProvenanceBadge provenance="derived" label={t("p.derived")} />} />
    </List>
  );
}

function HistoryRow({ session, format, setText }: { readonly session: ExerciseSession; readonly format: TrainingFormat; readonly setText: (s: ExerciseSet) => string }) {
  const { fmt, t } = format;
  return (
    <ListItem
      title={<Link to={`/training/log/session/${session.sessionId}`}>{fmt.day(todayOf(session.atMs))}</Link>}
      description={session.sets.map(setText).join(" · ")}
      value={session.volumeKg === null ? undefined : `${fmt.number(session.volumeKg, 0)} kg`}
      valueNote={session.volumeKg === null ? undefined : t("log.volume")}
    />
  );
}
