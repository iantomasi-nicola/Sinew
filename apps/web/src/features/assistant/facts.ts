import { enoughRecorded, journalRecap, sorenessSummary, SORENESS_GROUPS, type AssistantCategory, type AssistantFact, type DailyWellness, type IsoDate, type JournalEntry, type SorenessDay, type SorenessGroup } from "@sinew/domain";
import type { InsightsFormat } from "../insights/format";
import { measureMean, measureValues, type Measure } from "../insights/model";
import type { BodyData } from "../progress/data";
import type { Entry } from "../training/log";
import type { AssistantKey } from "./messages";
import type { Period, Span } from "./period";

/*
  The figures the assistant may be given: means and totals of the period, worked out by the same functions as the Trends screen and written as
  it writes them. No single day, no name of a food, a session or a place. Pure.
*/

const MEASURES: readonly (readonly [AssistantCategory, readonly Measure[]])[] = [
  ["nutrition", ["kcal", "protein", "carbs", "fat", "water"]],
  ["wellbeing", ["sleep", "restingHeartRate", "hrvRmssd", "hrvSdnn", "hrvUnspecified", "mood", "energy", "stress", "sleepQuality"]],
  ["body", ["weight", "bodyFat"]],
];
const MOST_SPORTS = 4;
const MOST_GROUPS = 3;

export interface FactSources {
  readonly body: BodyData;
  readonly wellness: ReadonlyMap<IsoDate, DailyWellness>;
  readonly soreness: readonly SorenessDay[];
  readonly journal: readonly JournalEntry[];
  readonly entries: readonly Entry[];
}

export interface FactWords {
  readonly f: InsightsFormat;
  readonly tf: (key: AssistantKey, values?: Readonly<Record<string, string | number>>) => string;
  readonly sport: (sport: string) => string;
  readonly group: (group: SorenessGroup) => string;
}

/** `null` when the diary cannot be read. */
export function assistantFacts(sources: FactSources, period: Period, words: FactWords): readonly AssistantFact[] | null {
  const now = measureValues(sources.body, sources.wellness, period.now.to, period.now.days);
  const before = measureValues(sources.body, sources.wellness, period.before.to, period.before.days);
  if (now === null || before === null) return null;
  const { f, tf } = words;
  const means = MEASURES.flatMap(([category, measures]) =>
    measures.flatMap((measure): AssistantFact[] => {
      const current = measureMean(measure, now[measure], period.now.to, period.now.days);
      if (current.mean === null) return [];
      const what = f.t(`in.m.${measure}`);
      const provenance = measure === "bodyFat" ? "estimated" : "derived";
      const written = f.measure(measure);
      const mean: AssistantFact = { category, label: tf("as.f.mean", { what }), shown: written.text(current.mean), basis: tf("as.f.days", { n: current.recordedDays, days: current.days }), provenance };
      const previous = measureMean(measure, before[measure], period.before.to, period.before.days);
      if (previous.mean === null || !enoughRecorded(current.recordedDays, current.days) || !enoughRecorded(previous.recordedDays, previous.days)) return [mean];
      return [
        mean,
        {
          category,
          label: tf("as.f.change", { what }),
          shown: written.change(current.mean, previous.mean),
          basis: tf("as.f.daysBoth", { n: current.recordedDays, days: current.days, pn: previous.recordedDays, pdays: previous.days }),
          provenance,
        },
      ];
    }),
  );
  return [...means.filter((x) => x.category === "nutrition"), ...trainingFacts(sources.entries, period, words), ...means.filter((x) => x.category !== "nutrition"), ...lifestyleFacts(sources, period.now, words)];
}

interface Totals {
  readonly sessions: number;
  readonly seconds: number;
  readonly meters: number | null;
}

function totals(entries: readonly Entry[]): Totals {
  const meters = entries.flatMap((e) => (e.kind === "activity" && e.meters !== undefined ? [e.meters] : []));
  return { sessions: entries.length, seconds: entries.reduce((sum, e) => sum + e.seconds, 0), meters: meters.length === 0 ? null : meters.reduce((a, b) => a + b, 0) };
}

/** Totals exist only for days the log covers: before the first recorded session nothing is known, which is not zero. */
function trainingFacts(entries: readonly Entry[], period: Period, { f, tf, sport }: FactWords): readonly AssistantFact[] {
  const first = entries.reduce<IsoDate | null>((min, e) => (min === null || e.day < min ? e.day : min), null);
  const inside = (s: Span): readonly Entry[] => entries.filter((e) => e.day >= s.from && e.day <= s.to);
  const own = inside(period.now);
  if (first === null || first > period.now.to) return [];
  const fact = (label: string, shown: string, basis = tf("as.f.log")): AssistantFact => ({ category: "training", label, shown, basis, provenance: "derived" });
  const lines = (t: Totals, label: (what: string) => string): AssistantFact[] => [
    fact(label(tf("as.f.sessions")), f.number(t.sessions, 0)),
    fact(label(tf("as.f.time")), f.time(t.seconds)),
    ...(t.meters === null ? [] : [fact(label(tf("as.f.distance")), f.tf("in.u.km", { v: f.number(t.meters / 1000, 1) }))]),
  ];
  const names = [...new Set(own.map((e) => (e.kind === "activity" ? e.sport : null)))];
  const sports = names
    .map((name) => ({ name, total: totals(own.filter((e) => (e.kind === "activity" ? e.sport : null) === name)) }))
    .sort((a, b) => b.total.seconds - a.total.seconds);
  return [
    ...lines(totals(own), (what) => what),
    // One sport alone would repeat the total.
    ...(sports.length < 2 ? [] : sports.slice(0, MOST_SPORTS).map(({ name, total }) => fact(tf("as.f.sportTime", { sport: name === null ? tf("as.f.live") : sport(name) }), f.time(total.seconds), tf("as.f.logSport", { n: total.sessions })))),
    ...(period.whole && first <= period.before.from ? lines(totals(inside(period.before)), (what) => tf("as.f.before", { what })) : []),
  ];
}

function lifestyleFacts({ soreness, journal }: FactSources, now: Span, { f, tf, group }: FactWords): readonly AssistantFact[] {
  const sore = sorenessSummary(soreness, now.to, now.days);
  const notes = journalRecap(journal, now.from, now.to);
  const fact = (label: string, value: number, basis: string): AssistantFact => ({ category: "wellbeing", label, shown: f.number(value, 0), basis, provenance: "derived" });
  return [
    ...SORENESS_GROUPS.filter((g) => sore.soreDays[g] > 0)
      .sort((a, b) => sore.soreDays[b] - sore.soreDays[a])
      .slice(0, MOST_GROUPS)
      .map((g) => fact(tf("as.f.soreDays", { group: group(g) }), sore.soreDays[g], tf("as.f.soreBasis", { n: sore.recordedDays, days: now.days }))),
    ...(notes.notes === 0 ? [] : [fact(tf("as.f.journal"), notes.notes, tf("as.f.journalBasis", { n: notes.daysWritten, days: now.days }))]),
  ];
}
