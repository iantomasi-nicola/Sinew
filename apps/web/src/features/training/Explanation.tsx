import { printScript, stepAt, type ConcreteTarget, type IntensityClass, type TimeSummary, type UnknownReason, type Workout, type WorkoutExplanation } from "@sinew/domain";
import { Facts, List, ListItem, Metric, MetricGrid, Section } from "@sinew/ui";
import { stepLine } from "./editor";
import type { TrainingFormat } from "./format";
import styles from "./Editor.module.css";
import shared from "./Training.module.css";

const REASONS: Readonly<Record<UnknownReason, "x.distance-without-pace" | "x.reps-without-rep-time" | "x.set-rest-unset">> = {
  "distance-without-pace": "x.distance-without-pace",
  "reps-without-rep-time": "x.reps-without-rep-time",
  "set-rest-unset": "x.set-rest-unset",
};

function intensityText(c: IntensityClass, format: TrainingFormat): string {
  const { t } = format;
  switch (c.kind) {
    case "zone":
      return `Z${String(c.zone)}`;
    case "rpe":
      return `RPE ${String(c.rpe)}`;
    case "percent": {
      const of = c.of === "pace" ? t("x.of.pace") : c.of === "ftp" ? "FTP" : t("x.of.hr");
      return `${c.from === undefined ? "" : `${String(c.from)}–`}${String(c.percent)}% ${of}`;
    }
    case "untargeted":
      return t("x.untargeted");
    case "strength":
      return t("x.strength");
    case "rest":
      return t("x.rest");
    case "emom":
      return "EMOM";
    case "amrap":
      return "AMRAP";
  }
}

function concreteText(c: ConcreteTarget, format: TrainingFormat): string {
  const { pace, fmt } = format;
  if (c.of === "pace") return c.fromSecondsPerKm === undefined ? pace(c.secondsPerKm) : `${pace(c.fromSecondsPerKm)} → ${pace(c.secondsPerKm)}`;
  if (c.of === "ftp") return `${c.fromWatts === undefined ? "" : `${fmt.number(c.fromWatts, 0)} → `}${fmt.number(c.watts, 0)} W`;
  return `${c.fromBpm === undefined ? "" : `${fmt.number(c.fromBpm, 0)} → `}${fmt.number(c.bpm, 0)} bpm`;
}

const PHASE_KEY = { warmup: "x.phase.warmup", main: "x.phase.main", cooldown: "x.phase.cooldown" } as const;
const BLOCK_KEY = { repeat: "x.block.repeat", circuit: "x.block.circuit", emom: "x.block.emom", amrap: "x.block.amrap" } as const;

/**
 * «What this script says»: the understanding of the domain (`explainWorkout`) put into words. The numbers are the domain's; a time that is
 * only partly known reads «at least …», and every piece with no time says why and what would make it known. Nothing is guessed here.
 */
export function Explanation({ workout, explanation, format, referencesHint }: { readonly workout: Workout; readonly explanation: WorkoutExplanation; readonly format: TrainingFormat; readonly referencesHint: boolean }) {
  const { t, tf, timeTotal } = format;
  const summary: TimeSummary = explanation.summary;
  const stepTextAt = (path: readonly number[]): string => {
    const step = stepAt(workout, path);
    return step === undefined ? "" : stepLine(printScript({ steps: [step] }));
  };
  const concrete = explanation.steps.filter((s) => s.concrete !== undefined);
  const unknownKinds = [...new Set(explanation.unknown.map((u) => u.reason))];
  const counts = explanation.counts;

  return (
    <Section title={t("x.title")} description={t("x.lead")}>
      {/* The total is the big figure above the script; here only what it does not say: work against recovery, and only when there is recovery. */}
      {summary.recovery.seconds !== 0 && (
        <MetricGrid label={t("x.times")}>
          <Metric label={t("x.work")} value={timeTotal(summary.work)} />
          <Metric label={t("x.recovery")} value={timeTotal(summary.recovery)} />
        </MetricGrid>
      )}
      <Facts
        items={[
          ...(counts.intervals > 0 ? [{ label: t("x.intervals"), value: String(counts.intervals) }] : []),
          ...(counts.sets > 0 ? [{ label: t("x.sets"), value: String(counts.sets) }] : []),
          ...(counts.rounds > 0 ? [{ label: t("x.rounds"), value: String(counts.rounds) }] : []),
        ]}
      />
      {explanation.phases.length > 1 && (
        <List label={t("x.phases")}>
          {explanation.phases.map((p) => (
            <ListItem key={p.phase} title={t(PHASE_KEY[p.phase])} value={timeTotal(p.summary.total)} />
          ))}
        </List>
      )}
      {summary.byIntensity.length > 0 && (
        <List label={t("x.byIntensity")}>
          {summary.byIntensity.map((row, i) => (
            <ListItem key={i} title={intensityText(row.intensity, format)} value={timeTotal(row.time)} />
          ))}
        </List>
      )}
      {explanation.blocks.length > 0 && (
        <List label={t("x.blocks")}>
          {explanation.blocks.map((b) => (
            <ListItem
              key={b.path.join(".")}
              title={tf(BLOCK_KEY[b.kind], { count: String(b.count) })}
              description={b.executions === 1 ? stepTextAt(b.path) : tf("x.blockRuns", { n: String(b.executions), what: stepTextAt(b.path) })}
              value={timeTotal(b.summary.total)}
            />
          ))}
        </List>
      )}
      {concrete.length > 0 && (
        <List label={t("x.concrete")}>
          {concrete.map((s) => (
            <ListItem key={s.path.join(".")} title={stepTextAt(s.path)} value={s.concrete === undefined ? "" : concreteText(s.concrete, format)} />
          ))}
        </List>
      )}
      {unknownKinds.length > 0 && (
        <div className={styles["unknown"]} role="note">
          {unknownKinds.map((reason) => (
            <p key={reason} className={shared["muted"]}>
              {tf(REASONS[reason], { count: String(explanation.unknown.filter((u) => u.reason === reason).length) })}
            </p>
          ))}
          {referencesHint && <p className={shared["muted"]}>{t("x.referencesHint")}</p>}
        </div>
      )}
    </Section>
  );
}
