import { createActivity, createPersonalRecord, createRecordDismissal, suggestRecords, type ActivityError, type ActivityInput, type IsoDate, type PersonalRecord, type RecordKind, type RecordUnit } from "@sinew/domain";
import { icuKey, icuSport } from "@sinew/domain/intervals-icu";
import { activityToData } from "./activity-records";
import { icuRecordId } from "./icu-records";
import { dayOf, field, isLegacyId, isObj, listOf, numberOf, textOf, type Obj } from "./legacy-read";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { personalRecordToData, recordDismissalToData } from "./record-records";

/**
 * What was DONE in the old Engine: the sessions of the daily log (`logm.days[d].workouts`) and the measured results
 * of `train` (`calis`, `pbs`, `tests`, `circuitLog`, `topSets`). No formula runs here: a result is either a measurement
 * that fits a Sinew record or it waits in quarantine with the reason. An estimated 1RM is never stored (SCI-TR-04).
 */

// ---------------------------------------------------------------- done sessions → activities

/** Fields of a done session that become part of an activity. */
const WORKOUT_READ = new Set(["wid", "sport", "min", "km", "hr", "kcal", "elev", "ext", "exts", "src", "sid"]);

/** The optional measurements an activity can lose when the domain refuses them (reported, never fixed). */
const DROPPABLE: ReadonlyMap<ActivityError, { readonly key: "distanceMeters" | "elevationGainMeters" | "avgHeartRate" | "energyKcal"; readonly legacy: string }> = new Map([
  ["invalid-distance", { key: "distanceMeters", legacy: "km" }],
  ["invalid-elevation", { key: "elevationGainMeters", legacy: "elev" }],
  ["invalid-heart-rate", { key: "avgHeartRate", legacy: "hr" }],
  ["invalid-energy", { key: "energyKcal", legacy: "kcal" }],
] as const);

const positive = (value: unknown): number | null => {
  const n = numberOf(value);
  return n !== null && n > 0 ? n : null;
};

/** The intervals.icu id of a recording the old Engine fetched (`ext: "icu-a-<id>"`), or null. */
const deviceId = (ext: unknown): string | null => (typeof ext === "string" && ext.startsWith("icu-a-") && ext.length > 6 ? ext.slice(6, 86) : null);

/**
 * The done sessions of one log day. One legacy session is ONE activity with ONE source:
 *  - recorded by a device through intervals.icu (`ext` or `exts` `icu-a-<id>`): source `intervals` and the SAME id the intervals.icu import gives
 *    that activity, so reading intervals.icu later updates it instead of adding a second one;
 *  - recorded with the old live player (`sid`): source `app`;
 *  - typed or ticked off by hand: source `manual`.
 * The recordings of the old player (`wsess`) stay in quarantine: the sets are not a Sinew session. Only their refused record suggestions are read.
 */
export function importDoneSessions(b: LegacyPlanBuilder, dayPath: string, day: IsoDate, raw: Obj): void {
  const players = new Set(listOf(field(raw, "wsess")).flatMap((s) => (isObj(s) && typeof field(s, "id") === "string" ? [field(s, "id") as string] : [])));
  const names = new Map<string, number>();
  const sessions = field(raw, "workouts");
  if (sessions !== undefined && sessions !== null && !Array.isArray(sessions)) b.quarantined(`${dayPath}/workouts`, "the done sessions are not a list", sessions);
  listOf(sessions).forEach((w, index) => {
    const own = isObj(w) && isLegacyId(field(w, "wid")) ? (field(w, "wid") as string) : `#${index}`;
    const n = (names.get(own) ?? 0) + 1;
    names.set(own, n);
    importSession(b, `${dayPath}/workouts/${n === 1 ? own : `${own}~${n}`}`, day, w, players);
  });
  listOf(field(raw, "wsess")).forEach((s, index) => {
    const path = `${dayPath}/wsess/${index}`;
    b.quarantined(path, "recording of the old live player: its sets are not a Sinew session (the session itself is an activity)", s);
    importRefusedSuggestions(b, path, s);
  });
}

function importSession(b: LegacyPlanBuilder, path: string, day: IsoDate, w: unknown, players: ReadonlySet<string>): void {
  if (!isObj(w)) {
    b.quarantined(path, "not an object", w);
    return;
  }
  const sport = textOf(field(w, "sport"))?.trim() ?? "";
  if (sport === "Rest") {
    b.skip(path, "rest day marker, not a session");
    return;
  }
  b.unmappedFields("logm.workouts", w, WORKOUT_READ);
  if (sport === "") {
    b.quarantined(path, "done session without a sport", w);
    return;
  }
  const minutes = positive(field(w, "min"));
  if (minutes === null) {
    b.quarantined(path, "done session without a duration (minutes missing or not above 0)", w);
    return;
  }
  const devices = [field(w, "ext"), ...listOf(field(w, "exts"))].map(deviceId).filter((id): id is string => id !== null);
  if (devices.length === 0 && field(w, "src") === "intervals") {
    b.quarantined(path, "recorded by intervals.icu but without its activity id: it is read again from intervals.icu, not copied", w);
    return;
  }
  const sid = textOf(field(w, "sid"));
  const first = devices[0];
  const source = first !== undefined ? "intervals" : sid !== null && players.has(sid) ? "app" : "manual";
  const id = first !== undefined ? icuRecordId(icuKey("activity", first)) : b.idFor("activities", path);
  if (b.has("activities", id)) {
    b.quarantined(path, "the same intervals.icu recording is in the log twice", w);
    return;
  }
  if (devices.length > 1) b.warn(path, `${devices.length} intervals.icu recordings merged in one session: only the first is the activity, the others are read again from intervals.icu`);

  const measured = {
    distanceMeters: positive(field(w, "km")) === null ? null : Math.round((positive(field(w, "km")) as number) * 1000),
    elevationGainMeters: positive(field(w, "elev")),
    avgHeartRate: positive(field(w, "hr")),
    energyKcal: positive(field(w, "kcal")),
  };
  const left = new Set<string>();
  // The factory judges. A refused optional measurement is left out and reported; anything else sends the session to quarantine.
  for (let attempt = 0; attempt <= DROPPABLE.size; attempt += 1) {
    const input: ActivityInput = {
      id,
      source,
      sport: icuSport(sport)?.sport ?? sport,
      day,
      durationSeconds: Math.round(minutes * 60),
      ...(measured.distanceMeters === null || left.has("distanceMeters") ? {} : { distanceMeters: measured.distanceMeters }),
      ...(measured.elevationGainMeters === null || left.has("elevationGainMeters") ? {} : { elevationGainMeters: measured.elevationGainMeters }),
      ...(measured.avgHeartRate === null || left.has("avgHeartRate") ? {} : { avgHeartRate: measured.avgHeartRate }),
      ...(measured.energyKcal === null || left.has("energyKcal") ? {} : { energyKcal: measured.energyKcal }),
    };
    const made = createActivity(input);
    if (made.ok) {
      b.add("activities", path, activityToData(made.value), w, id);
      return;
    }
    const drop = DROPPABLE.get(made.error);
    if (drop === undefined) {
      b.quarantined(path, `activity: ${made.error}`, w);
      return;
    }
    b.warn(path, `${drop.legacy} left out: ${made.error}`);
    left.add(drop.key);
  }
  b.quarantined(path, "activity: too many refused measurements", w);
}

/** A suggestion the user refused in the old player (`rec[].no`): a Sinew refusal, so it is not proposed again. */
function importRefusedSuggestions(b: LegacyPlanBuilder, sessionPath: string, session: unknown): void {
  listOf(isObj(session) ? field(session, "rec") : undefined).forEach((r, index) => {
    if (!isObj(r) || field(r, "no") !== true || field(r, "done") === true) return;
    const path = `${sessionPath}/rec/${index}`;
    const kind: RecordKind | null = field(r, "k") === "hold" ? "longest-hold" : field(r, "k") === "reps" ? "max-reps" : null;
    const subject = textOf(field(r, "ex"))?.trim() ?? "";
    const value = positive(field(r, "val"));
    if (kind === null || subject === "" || value === null) return;
    const made = createRecordDismissal({ id: b.idFor("record_dismissals", path), subject, kind, value });
    if (made.ok) b.add("record_dismissals", path, recordDismissalToData(made.value), r);
    else b.quarantined(path, `refused suggestion: ${made.error}`, r);
  });
}

// ---------------------------------------------------------------- measured results → personal records

/** The lists of `train` that hold results. The others (goals, races, programmes, AMRAP log, templates…) are not records. */
export const RESULT_LISTS = ["calis", "pbs", "tests", "circuitLog", "topSets"] as const;
export type ResultList = (typeof RESULT_LISTS)[number];

const RESULT_FIELDS: Readonly<Record<ResultList, ReadonlySet<string>>> = {
  calis: new Set(["id", "date", "ex", "test", "val"]),
  pbs: new Set(["id", "date", "dist", "sec"]),
  tests: new Set(["id", "date", "kind", "km", "sec"]),
  circuitLog: new Set(["id", "date", "circuit", "sec", "kg"]),
  topSets: new Set(["id", "date", "ex", "kg", "reps", "rir"]),
};

/** Standard distances of the old running records (`RACE_DIST`), with the 1.2% tolerance the old Engine used to match a race. */
const DISTANCES: readonly (readonly [label: string, km: number, aliases: readonly string[]])[] = [
  ["3 km", 3, ["3k"]],
  ["5 km", 5, ["5k"]],
  ["10 km", 10, ["10k"]],
  ["Half marathon", 21.0975, ["21k", "Half marathon"]],
  ["Marathon", 42.195, ["42k", "Marathon"]],
];
const DISTANCE_TOLERANCE = 0.012;

interface Candidate {
  readonly path: string;
  readonly kind: RecordKind;
  readonly subject: string;
  readonly value: number;
  readonly unit: RecordUnit;
  readonly day: IsoDate;
  readonly context?: string;
  readonly original: unknown;
}

type Mapped = { readonly ok: true; readonly candidate: Omit<Candidate, "path" | "original" | "day"> } | { readonly ok: false; readonly reason: string };
const mapped = (kind: RecordKind, unit: RecordUnit, subject: string, value: number, context?: string): Mapped => ({
  ok: true,
  candidate: { kind, unit, subject, value, ...(context === undefined ? {} : { context }) },
});
const refused = (reason: string): Mapped => ({ ok: false, reason });

function mapResult(list: ResultList, row: Obj): Mapped {
  switch (list) {
    case "calis": {
      const ex = textOf(field(row, "ex"))?.trim() ?? "";
      if (ex === "") return refused("no exercise");
      const value = positive(field(row, "val"));
      if (value === null) return refused("no result above 0");
      const test = textOf(field(row, "test")) ?? "";
      if (test === "Max reps (BW)") return mapped("max-reps", "reps", ex, value);
      if (test === "Hold (s)") return mapped("longest-hold", "s", ex, value);
      const rm = /^(\d{1,2})RM/.exec(test);
      // A measured nRM: the load added to the body, at exactly n repetitions. The weight lifted is the measure; nothing is converted to a 1RM.
      if (rm !== null && Number(rm[1]) >= 1) return mapped("max-load", "kg", `${ex} ${rm[1]}RM`, value, "added weight");
      return refused(`calisthenics test "${test.slice(0, 30)}": not a kind of record Sinew knows`);
    }
    case "pbs": {
      const dist = textOf(field(row, "dist")) ?? "";
      const known = DISTANCES.find(([, , aliases]) => aliases.includes(dist));
      if (known === undefined) return refused(`running best over "${dist.slice(0, 30)}": not a standard distance`);
      const sec = positive(field(row, "sec"));
      return sec === null ? refused("no time above 0") : mapped("best-time", "s", known[0], sec);
    }
    case "tests": {
      const kind = textOf(field(row, "kind")) ?? "";
      if (kind !== "Race") return refused(`running test "${kind.slice(0, 30)}": its use (zones, thresholds) belongs to the scientific register, it is not a record`);
      const km = positive(field(row, "km"));
      const sec = positive(field(row, "sec"));
      if (km === null || sec === null) return refused("race without distance or time");
      const known = DISTANCES.find(([, d]) => Math.abs(d - km) / d < DISTANCE_TOLERANCE);
      return known === undefined ? refused(`race over ${km} km: not a standard distance`) : mapped("best-time", "s", known[0], sec);
    }
    case "circuitLog": {
      const circuit = textOf(field(row, "circuit"))?.trim() ?? "";
      if (circuit === "") return refused("no circuit name");
      const sec = positive(field(row, "sec"));
      if (sec === null) return refused("no time above 0");
      const kg = positive(field(row, "kg"));
      return mapped("best-time", "s", circuit, sec, kg === null ? undefined : `with +${kg} kg`);
    }
    case "topSets":
      // The old player chose the "top set" of a session by an estimated 1RM ranking and stored an unknown RIR as 0: this is not a measured maximum.
      return refused("top set of a session, picked by the old estimated-1RM ranking with an RIR stored as 0 when unknown: not a measured maximum (SCI-TR-04)");
  }
}

/**
 * The measured results of `train` as personal records. Every result is a measurement; only those that were a record when they were
 * logged are kept, judged by the domain's own `suggestRecords` in date order (the first result of a subject is the first record, a
 * later one must beat the best so far). The others are skipped with the value they did not beat, still in the file.
 */
export function importResults(b: LegacyPlanBuilder, train: unknown): void {
  const candidates: Candidate[] = [];
  for (const list of RESULT_LISTS) {
    const taken = new Set<string>();
    listOf(field(isObj(train) ? train : {}, list)).forEach((row, index) => {
      const own = isObj(row) && isLegacyId(field(row, "id")) ? (field(row, "id") as string) : `#${index}`;
      const id = taken.has(own) ? `${own}~${index}` : own;
      taken.add(id);
      const path = `train/${list}/${id}`;
      if (!isObj(row)) {
        b.quarantined(path, "not an object", row);
        return;
      }
      b.unmappedFields(`train.${list}`, row, RESULT_FIELDS[list]);
      const day = dayOf(field(row, "date"));
      if (day === null) {
        b.quarantined(path, "no valid date", row);
        return;
      }
      const result = mapResult(list, row);
      if (!result.ok) b.quarantined(path, result.reason, row);
      else candidates.push({ ...result.candidate, path, day, original: row });
    });
  }

  const kept: PersonalRecord[] = [];
  const ordered = candidates.map((c, order) => ({ c, order })).sort((x, y) => (x.c.day === y.c.day ? x.order - y.order : x.c.day < y.c.day ? -1 : 1));
  for (const { c } of ordered) {
    const suggestions = suggestRecords(kept, [{ subject: c.subject, kind: c.kind, value: c.value, unit: c.unit, day: c.day, ...(c.context === undefined ? {} : { context: c.context }) }]);
    if (!suggestions.ok) {
      b.quarantined(c.path, `record: ${suggestions.error}`, c.original);
      continue;
    }
    if (suggestions.value.length === 0) {
      b.skip(c.path, `not better than the best so far for ${c.subject} (${c.kind}): not a record when it was logged`);
      continue;
    }
    const suggestion = suggestions.value[0];
    if (suggestion === undefined) continue;
    const made = createPersonalRecord({ id: b.idFor("personal_records", c.path), ...suggestion.record });
    if (!made.ok) b.quarantined(c.path, `record: ${made.error}`, c.original);
    else if (b.add("personal_records", c.path, personalRecordToData(made.value), c.original)) kept.push(made.value);
  }
}
