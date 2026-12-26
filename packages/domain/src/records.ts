import { isIsoDate, type IsoDate } from "./calendar";
import type { Goal } from "./checkin";
import { err, ok, type Result } from "./result";

/**
 * Personal records. The app SUGGESTS a record when a session beats the best so far; it never writes one by itself:
 * adding is the explicit `acceptSuggestion`, refusing is `dismissSuggestion`. The first result for a subject is a
 * reference to beat, not a record to announce.
 */
export type RecordError =
  | "invalid-id"
  | "invalid-kind"
  | "invalid-subject"
  | "invalid-value"
  | "invalid-unit"
  | "invalid-day"
  | "invalid-context"
  | "invalid-activity-id"
  | "unit-mismatch"
  | "duplicate-id";

export const RECORD_KINDS = ["max-reps", "max-load", "best-time", "longest-hold", "max-distance"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export type RecordUnit = "reps" | "kg" | "s" | "m";

const UNIT_OF: Readonly<Record<RecordKind, RecordUnit>> = {
  "max-reps": "reps",
  "max-load": "kg",
  "best-time": "s",
  "longest-hold": "s",
  "max-distance": "m",
};

export type PersonalRecord = Readonly<{
  id: string;
  kind: RecordKind;
  /** What was measured, e.g. "Pull-up" or "5 km". */
  subject: string;
  value: number;
  unit: RecordUnit;
  day: IsoDate;
  context?: string;
  activityId?: string;
}>;

export type PersonalRecordInput = PersonalRecord;

/** A record before it has an id: what a suggestion carries. */
export type RecordCandidate = Readonly<Omit<PersonalRecord, "id">>;

function blank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

function validateCandidate(input: RecordCandidate): RecordError | null {
  if (!(RECORD_KINDS as readonly unknown[]).includes(input.kind)) return "invalid-kind";
  if (blank(input.subject)) return "invalid-subject";
  if (typeof input.value !== "number" || !Number.isFinite(input.value) || !(input.value > 0)) return "invalid-value";
  if (input.unit !== UNIT_OF[input.kind]) return "invalid-unit";
  if (!isIsoDate(input.day)) return "invalid-day";
  if (input.context !== undefined && typeof input.context !== "string") return "invalid-context";
  if (input.activityId !== undefined && blank(input.activityId)) return "invalid-activity-id";
  return null;
}

function build(id: string, c: RecordCandidate): PersonalRecord {
  return Object.freeze({
    id,
    kind: c.kind,
    subject: c.subject.trim(),
    value: c.value,
    unit: c.unit,
    day: c.day,
    ...(c.context === undefined ? {} : { context: c.context }),
    ...(c.activityId === undefined ? {} : { activityId: c.activityId }),
  });
}

export function createPersonalRecord(input: PersonalRecordInput): Result<PersonalRecord, RecordError> {
  if (blank(input.id)) return err("invalid-id");
  const bad = validateCandidate(input);
  if (bad !== null) return err(bad);
  return ok(build(input.id, input));
}

/** For a time the best is the lowest value, for everything else the highest. */
function beats(kind: RecordKind, value: number, than: number): boolean {
  return kind === "best-time" ? value < than : value > than;
}

function subjectKey(subject: string): string {
  return subject.trim().toLowerCase();
}

function groupKey(subject: string, kind: RecordKind): string {
  return `${subjectKey(subject)}|${kind}`;
}

// ---------------------------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------------------------

/** One result of one session, as the log recorded it. */
export type SessionResult = Readonly<{
  subject: string;
  kind: RecordKind;
  value: number;
  unit: RecordUnit;
  day: IsoDate;
  context?: string;
  activityId?: string;
}>;

export type RecordSuggestion = Readonly<{
  record: RecordCandidate;
  /** The best value so far for this subject and kind; `null` for a first result. */
  previousBest: number | null;
  /** How much better, always positive; `null` for a first result. */
  improvement: number | null;
  /** True when nothing existed: a reference to beat, not a record to announce. */
  firstResult: boolean;
}>;

/** Suggestions already refused, as `subject|kind|value` keys, so the same value is not proposed again. */
export type Dismissed = ReadonlySet<string>;

export function suggestionKey(subject: string, kind: RecordKind, value: number): string {
  return `${subjectKey(subject)}|${kind}|${String(value)}`;
}

/**
 * Compares a session's results with the existing records and proposes. It NEVER adds to `existing`, which is
 * only read. Within a session the best result per subject and kind is the one compared. Equal or worse: no suggestion.
 */
export function suggestRecords(
  existing: readonly PersonalRecord[],
  results: readonly SessionResult[],
  dismissed: Dismissed = new Set<string>(),
): Result<readonly RecordSuggestion[], RecordError> {
  const best = new Map<string, SessionResult>();
  for (const r of results) {
    const bad = validateCandidate(r);
    if (bad !== null) return err(bad);
    const key = groupKey(r.subject, r.kind);
    const current = best.get(key);
    if (current === undefined || beats(r.kind, r.value, current.value)) best.set(key, r);
  }
  const out: RecordSuggestion[] = [];
  for (const [key, r] of best) {
    let previous: number | null = null;
    for (const e of existing) {
      if (groupKey(e.subject, e.kind) !== key) continue;
      if (e.unit !== r.unit) return err("unit-mismatch");
      if (previous === null || beats(e.kind, e.value, previous)) previous = e.value;
    }
    if (dismissed.has(suggestionKey(r.subject, r.kind, r.value))) continue;
    const candidate: RecordCandidate = Object.freeze({
      kind: r.kind,
      subject: r.subject.trim(),
      value: r.value,
      unit: r.unit,
      day: r.day,
      ...(r.context === undefined ? {} : { context: r.context }),
      ...(r.activityId === undefined ? {} : { activityId: r.activityId }),
    });
    if (previous === null) {
      out.push(Object.freeze({ record: candidate, previousBest: null, improvement: null, firstResult: true }));
    } else if (beats(r.kind, r.value, previous)) {
      const improvement = r.kind === "best-time" ? previous - r.value : r.value - previous;
      out.push(Object.freeze({ record: candidate, previousBest: previous, improvement, firstResult: false }));
    }
  }
  return ok(Object.freeze(out));
}

/** The explicit "Add to records": returns a NEW list with the suggestion added under `newId`. */
export function acceptSuggestion(existing: readonly PersonalRecord[], suggestion: RecordSuggestion, newId: string): Result<readonly PersonalRecord[], RecordError> {
  if (blank(newId)) return err("invalid-id");
  if (existing.some((r) => r.id === newId)) return err("duplicate-id");
  const created = createPersonalRecord({ id: newId, ...suggestion.record });
  if (!created.ok) return created;
  return ok(Object.freeze([...existing, created.value]));
}

/** The "No": nothing is stored as a record; only the set of refused values grows, so it is not proposed again. */
export function dismissSuggestion(dismissed: Dismissed, suggestion: RecordSuggestion): Dismissed {
  const next = new Set(dismissed);
  next.add(suggestionKey(suggestion.record.subject, suggestion.record.kind, suggestion.record.value));
  return next;
}

// ---------------------------------------------------------------------------------------------
// Refused suggestions, kept across sessions
// ---------------------------------------------------------------------------------------------

/** One refused suggestion as a stored fact: what was proposed (subject, kind, value) and that it was refused. */
export type RecordDismissal = Readonly<{
  id: string;
  subject: string;
  kind: RecordKind;
  value: number;
}>;

export type RecordDismissalInput = RecordDismissal;

/** The same rules as a record: a known kind, a subject, a value above zero. */
export function createRecordDismissal(input: RecordDismissalInput): Result<RecordDismissal, RecordError> {
  if (blank(input.id)) return err("invalid-id");
  if (!(RECORD_KINDS as readonly unknown[]).includes(input.kind)) return err("invalid-kind");
  if (blank(input.subject)) return err("invalid-subject");
  if (typeof input.value !== "number" || !Number.isFinite(input.value) || !(input.value > 0)) return err("invalid-value");
  return ok(Object.freeze({ id: input.id, subject: input.subject.trim(), kind: input.kind, value: input.value }));
}

/** The stored refusals of a suggestion, to hand to `suggestRecords`. */
export function dismissedKeys(dismissals: readonly RecordDismissal[]): Dismissed {
  return new Set(dismissals.map((d) => suggestionKey(d.subject, d.kind, d.value)));
}

/** The refusal to store for a suggestion the user said no to, under `id`. */
export function dismissalOf(id: string, suggestion: RecordSuggestion): Result<RecordDismissal, RecordError> {
  return createRecordDismissal({ id, subject: suggestion.record.subject, kind: suggestion.record.kind, value: suggestion.record.value });
}

// ---------------------------------------------------------------------------------------------
// Best per subject
// ---------------------------------------------------------------------------------------------

export type SubjectRecords = Readonly<{
  subject: string;
  kind: RecordKind;
  /** The best value ever; on a tie the earliest. */
  current: PersonalRecord;
  /** Every record of the subject and kind, oldest first (ties in input order). */
  history: readonly PersonalRecord[];
}>;

/** One entry per subject and kind, sorted by subject then kind. */
export function bestBySubject(records: readonly PersonalRecord[]): readonly SubjectRecords[] {
  const groups = new Map<string, PersonalRecord[]>();
  for (const r of records) {
    const key = groupKey(r.subject, r.kind);
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [r]);
    else list.push(r);
  }
  const out: SubjectRecords[] = [];
  for (const list of groups.values()) {
    const history = [...list].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    let current = history[0] as PersonalRecord;
    for (const r of history) if (beats(r.kind, r.value, current.value)) current = r;
    out.push(Object.freeze({ subject: current.subject, kind: current.kind, current, history: Object.freeze(history) }));
  }
  out.sort((a, b) => {
    const sa = subjectKey(a.subject);
    const sb = subjectKey(b.subject);
    if (sa !== sb) return sa < sb ? -1 : 1;
    return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
  });
  return Object.freeze(out);
}

// ---------------------------------------------------------------------------------------------
// Goals that name a subject
// ---------------------------------------------------------------------------------------------

/** What a goal reads from the records: the kind of record and how many record units one goal unit is (1 km = 1000 m). */
export type GoalMeasure = Readonly<{ kind: RecordKind; factor: number }>;

const GOAL_UNIT_FACTORS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  distance: { m: 1, km: 1000 },
  time: { s: 1, sec: 1, min: 60, h: 3600 },
  load: { kg: 1 },
  reps: { reps: 1, rep: 1, rip: 1 },
};

/**
 * How a goal is measured against the records, or `null` when it cannot be: no subject, a kind records do not carry (custom, weight,
 * body fat) or a unit that is not in the table. A time that goes down is a best time; one that goes up is a hold.
 */
export function goalMeasure(goal: Goal): GoalMeasure | null {
  if (goal.subject === undefined) return null;
  const factor = GOAL_UNIT_FACTORS[goal.kind]?.[goal.unit.trim().toLowerCase()];
  if (factor === undefined) return null;
  const kind: RecordKind | null =
    goal.kind === "distance" ? "max-distance" : goal.kind === "time" ? (goal.direction === "decrease" ? "best-time" : "longest-hold") : goal.kind === "load" ? "max-load" : goal.kind === "reps" ? "max-reps" : null;
  return kind === null ? null : Object.freeze({ kind, factor });
}

/**
 * The value of a goal on each day a matching record exists: the best result so far (never the latest), in the goal's own unit; results from before the goal started count on its start day. Empty
 * when the goal cannot be measured. It feeds `goalProgress`, so the goal's start day and today are applied there.
 */
export function goalValuesFromRecords(goal: Goal, records: readonly PersonalRecord[]): ReadonlyMap<IsoDate, number> {
  const measure = goalMeasure(goal);
  const out = new Map<IsoDate, number>();
  if (measure === null || goal.subject === undefined) return out;
  const wanted = subjectKey(goal.subject);
  const own = records.filter((r) => r.kind === measure.kind && subjectKey(r.subject) === wanted).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  let best: number | null = null;
  for (const r of own) {
    if (best === null || beats(measure.kind, r.value, best)) best = r.value;
    // What was reached before the goal started is where it stands on its first day.
    out.set(r.day < goal.startDay ? goal.startDay : r.day, best / measure.factor);
  }
  return out;
}
