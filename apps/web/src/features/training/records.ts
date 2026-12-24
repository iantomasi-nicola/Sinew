import { bestBySubject, daysBetween, type Goal, type PersonalRecord, type RecordKind, type RecordUnit, type IsoDate } from "@sinew/domain";
import { CRITICAL_SPEED_MAX_M, CRITICAL_SPEED_MIN_M, type Effort } from "@sinew/science";

/*
  The pure half of the records screen. Records are results the person MEASURED (SCI-TR-04: no 1RM is ever estimated from reps), so they are
  shown as measured. The running domains and the critical speed come from `@sinew/science` (SCI-TR-01/02) and only from the person's own
  best times; nothing here chooses a formula.
*/

/** The unit each kind of record is stored in: the domain refuses any other, so a wrong table is caught by the factory, not stored. */
export const UNIT_OF: Readonly<Record<RecordKind, RecordUnit>> = {
  "max-reps": "reps",
  "max-load": "kg",
  "best-time": "s",
  "longest-hold": "s",
  "max-distance": "m",
};

const isTime = (kind: RecordKind): boolean => kind === "best-time" || kind === "longest-hold";
export const isTimeKind = isTime;

/**
 * The distance a subject names, in metres: «400 m», «5km», «1,5 km», «10k». A number with no unit is NOT read (it could be metres or
 * kilometres), and nothing else is guessed: «half marathon» is not a distance here.
 */
export function distanceOf(subject: string): number | null {
  const text = subject.trim().toLowerCase().replace(",", ".");
  const split = text.search(/[a-z]/);
  const number = split === -1 ? text : text.slice(0, split).trim();
  const unit = split === -1 ? "" : text.slice(split).trim();
  if (!/^\d+(\.\d+)?$/.test(number)) return null;
  const value = Number(number);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (unit === "m" || unit === "mt" || unit === "mtr") return value;
  if (unit === "km" || unit === "k") return value * 1000;
  return null;
}

export interface UsedEffort {
  readonly subject: string;
  readonly day: IsoDate;
  readonly effort: Effort;
}

/** The efforts of the source come from the 16 weeks before one race (Smyth 2020): farther apart they describe two different levels of fitness. */
export const EFFORTS_MAX_SPAN_DAYS = 16 * 7;

/** Days between the oldest and the newest effort; 0 with none. */
export function effortsSpanDays(efforts: readonly UsedEffort[]): number {
  const days = efforts.map((e) => e.day).sort();
  const [first, last] = [days[0], days.at(-1)];
  return first === undefined || last === undefined ? 0 : daysBetween(first, last);
}

/**
 * The best time of every distance the model was verified on (400-5000 m): the efforts the critical speed is fitted on. Two subjects that
 * name the same distance («5 km», «5000 m») are one effort, the fastest.
 */
export function effortsOf(records: readonly PersonalRecord[]): readonly UsedEffort[] {
  const byDistance = new Map<number, UsedEffort>();
  for (const group of bestBySubject(records)) {
    if (group.kind !== "best-time") continue;
    const meters = distanceOf(group.subject);
    if (meters === null || meters < CRITICAL_SPEED_MIN_M || meters > CRITICAL_SPEED_MAX_M) continue;
    const known = byDistance.get(meters);
    if (known !== undefined && known.effort.timeS <= group.current.value) continue;
    byDistance.set(meters, { subject: group.subject, day: group.current.day, effort: { timeS: group.current.value, distanceM: meters } });
  }
  return [...byDistance.values()];
}

/** The goals that belong to training; weight and body fat are shown in Progress. */
export const trainingGoals = (goals: readonly Goal[]): readonly Goal[] => goals.filter((g) => g.kind !== "weight" && g.kind !== "body-fat");
