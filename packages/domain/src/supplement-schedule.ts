import { addDays, weekdayIndex, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";
import { SUPPLEMENT_LATE, type Supplement, type SupplementIntake } from "./supplement";

/**
 * What a day asks of the person, worked out from the definitions and the ticks: the clock time of every dose (a token tied to a meal
 * is resolved with the person's usual meal times), whether it was taken, the stock that is left and the adherence of a week. Pure
 * functions: the screen passes the day, the minute of the day and the records in; nothing is read from the clock and nothing is written.
 */

/** The person's usual times of the day, `HH:MM`: breakfast, lunch, dinner and going to bed. */
export type MealTimes = Readonly<{ b: string; l: string; d: string; bed: string }>;

/** Used until the person sets their own (SNW-1101): a choice of Sinew, not a measured value. */
export const DEFAULT_MEAL_TIMES: MealTimes = Object.freeze({ b: "07:30", l: "12:30", d: "19:30", bed: "22:30" });

export type MealTimesError = "invalid-b" | "invalid-l" | "invalid-d" | "invalid-bed" | "out-of-order";

const INVALID = { b: "invalid-b", l: "invalid-l", d: "invalid-d", bed: "invalid-bed" } as const;

/** The person's own times (SNW-1101): each a real `HH:MM`, and the day in order (breakfast, lunch, dinner, bed), so «after dinner» never lands before lunch. */
export function createMealTimes(input: MealTimes): Result<MealTimes, MealTimesError> {
  const parts = [["b", input.b], ["l", input.l], ["d", input.d], ["bed", input.bed]] as const;
  for (const [key, clock] of parts) if (typeof clock !== "string" || clockMinutes(clock) === null) return err(INVALID[key]);
  const [b, l, d, bed] = parts.map(([, clock]) => clockMinutes(clock) ?? 0);
  if (!((b ?? 0) < (l ?? 0) && (l ?? 0) < (d ?? 0) && (d ?? 0) < (bed ?? 0))) return err("out-of-order");
  return ok({ b: input.b, l: input.l, d: input.d, bed: input.bed });
}

/** The meals a log entry can be filed under at a given hour. */
export type MealSlotAt = "breakfast" | "lunch" | "snack" | "dinner";
const NIGHT_UNTIL = 4 * 60;
const MEAL_WINDOW = 120;

/**
 * The meal a person is most likely logging at a minute of the day, from THEIR usual times: breakfast up to halfway to lunch, lunch for two
 * hours after its time, dinner from two hours before its time, a snack in between and in the small hours. A starting choice, changed with one tap.
 */
export function mealAt(minutes: number, meals: MealTimes): MealSlotAt {
  const at = (meal: keyof MealTimes): number => clockMinutes(meals[meal]) ?? clockMinutes(DEFAULT_MEAL_TIMES[meal]) ?? 0;
  const [b, l, d] = [at("b"), at("l"), at("d")];
  const lunchStart = (b + l) / 2;
  const lunchEnd = l + MEAL_WINDOW < (l + d) / 2 ? l + MEAL_WINDOW : (l + d) / 2;
  const dinnerStart = d - MEAL_WINDOW > lunchEnd ? d - MEAL_WINDOW : lunchEnd;
  if (minutes < NIGHT_UNTIL) return "snack";
  if (minutes < lunchStart) return "breakfast";
  if (minutes < lunchEnd) return "lunch";
  return minutes < dinnerStart ? "snack" : "dinner";
}

/** «After a meal» is this many minutes after the usual time of that meal. */
export const AFTER_MEAL_MINUTES = 30;
/** A dose not taken this many minutes after its time is «overdue». */
export const OVERDUE_AFTER_MINUTES = 60;
/** A supplement with fewer than this many days of doses left is «low». */
export const LOW_STOCK_DAYS = 7;
/** The days an adherence figure looks back over, today included. */
export const SUPPLEMENT_ADHERENCE_DAYS = 7;

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const LAST_MINUTE = 23 * 60 + 59;

/** Minutes since midnight of `HH:MM`, or `null` when it is not a clock time. */
export function clockMinutes(clock: string): number | null {
  const match = CLOCK.exec(clock);
  return match === null ? null : Number(match[1]) * 60 + Number(match[2]);
}

/** `HH:MM` of a minute of the day, kept inside the same day (a dose after 23:30 is at 23:59 at the latest). */
export function minutesClock(minutes: number): string {
  const whole = minutes - (minutes % 1);
  const m = whole < 0 ? 0 : whole > LAST_MINUTE ? LAST_MINUTE : whole;
  const hours = (m - (m % 60)) / 60;
  return `${String(hours).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const MEAL_OF: Readonly<Record<string, keyof MealTimes>> = { "~b": "b", "~b+": "b", "~l": "l", "~l+": "l", "~d": "d", "~d+": "d", "~bed": "bed" };

/**
 * The clock time of a time token: a clock time is itself; `~b` `~l` `~d` are the usual time of the meal, `~b+` `~l+` `~d+` are
 * {@link AFTER_MEAL_MINUTES} later, `~bed` is the time of going to bed. A meal time that is not a clock time falls back to the default.
 */
export function resolveSupplementTime(token: string, meals: MealTimes = DEFAULT_MEAL_TIMES): string {
  if (clockMinutes(token) !== null) return token;
  const meal = MEAL_OF[token];
  if (meal === undefined) return token;
  const usual = clockMinutes(meals[meal]) ?? clockMinutes(DEFAULT_MEAL_TIMES[meal]) ?? 0;
  return minutesClock(token.endsWith("+") ? usual + AFTER_MEAL_MINUTES : usual);
}

/** True when the supplement is expected on `day`: active, started, and (if it names weekdays) on one of them. */
export function isDueOn(s: Supplement, day: IsoDate): boolean {
  if (!s.active) return false;
  if (s.since !== undefined && day < s.since) return false;
  return s.days.length === 0 || s.days.includes(weekdayIndex(day));
}

export type DoseStatus =
  /** Ticked at its time or later the same day. */
  | "taken"
  /** Ticked afterwards for a past day: the moment is not known. */
  | "late"
  /** Not ticked and its time has not come yet (or the day has not). */
  | "upcoming"
  /** Not ticked and its time has come. */
  | "due"
  /** Not ticked and more than {@link OVERDUE_AFTER_MINUTES} minutes past its time. */
  | "overdue"
  /** Not ticked on a day that is over. */
  | "missed";

export type Dose = Readonly<{
  supplement: Supplement;
  /** The time token of the definition this dose belongs to. */
  slot: string;
  /** The clock time it is due at, `HH:MM`. */
  clock: string;
  minutes: number;
  intake: SupplementIntake | null;
  status: DoseStatus;
}>;

/** Where «now» is: the person's calendar day and the minute of that day. */
export type Moment = Readonly<{ day: IsoDate; minutes: number }>;

function statusOf(intake: SupplementIntake | null, day: IsoDate, minutes: number, now: Moment): DoseStatus {
  if (intake !== null) return intake.takenAt === SUPPLEMENT_LATE ? "late" : "taken";
  if (day < now.day) return "missed";
  if (day > now.day || minutes > now.minutes) return "upcoming";
  return now.minutes - minutes > OVERDUE_AFTER_MINUTES ? "overdue" : "due";
}

/** Every dose due on `day`, by clock time and then by name. The ticks of other days, and of slots a definition no longer has, are ignored. */
export function dosesOn(day: IsoDate, supplements: readonly Supplement[], intakes: readonly SupplementIntake[], meals: MealTimes, now: Moment): readonly Dose[] {
  const taken = new Map<string, SupplementIntake>();
  for (const i of intakes) if (i.day === day) taken.set(`${i.supplementId}|${i.slot}`, i);
  const doses: Dose[] = [];
  for (const s of supplements) {
    if (!isDueOn(s, day)) continue;
    for (const slot of s.times) {
      const clock = resolveSupplementTime(slot, meals);
      const minutes = clockMinutes(clock) ?? 0;
      const intake = taken.get(`${s.id}|${slot}`) ?? null;
      doses.push({ supplement: s, slot, clock, minutes, intake, status: statusOf(intake, day, minutes, now) });
    }
  }
  return doses.sort((a, b) => a.minutes - b.minutes || a.supplement.name.localeCompare(b.supplement.name) || a.slot.localeCompare(b.slot));
}

export type DoseGroup = Readonly<{ clock: string; minutes: number; doses: readonly Dose[] }>;

/** The doses that fall on the same clock time, in one group each, earliest first. */
export function groupByClock(doses: readonly Dose[]): readonly DoseGroup[] {
  const groups = new Map<string, Dose[]>();
  for (const d of doses) groups.set(d.clock, [...(groups.get(d.clock) ?? []), d]);
  return [...groups.entries()].map(([clock, list]) => ({ clock, minutes: clockMinutes(clock) ?? 0, doses: list })).sort((a, b) => a.minutes - b.minutes);
}

/** A dose still to take on a day that is not over: everything not ticked and not missed. */
export const isPending = (d: Dose): boolean => d.status === "upcoming" || d.status === "due" || d.status === "overdue";

export type Remaining = Readonly<{ pending: number; total: number }>;

/** How many of the doses of a day are still to take, and how many there are. */
export function remaining(doses: readonly Dose[]): Remaining {
  return { pending: doses.filter(isPending).length, total: doses.length };
}

/** What is written in `takenAt` when a dose is ticked at `now` for `day`: the clock time on the day itself, `late` for a day that is over. */
export function takenAtFor(day: IsoDate, now: Moment): string {
  return day < now.day ? SUPPLEMENT_LATE : minutesClock(now.minutes);
}

// ---------------------------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------------------------

/**
 * The doses left: the counted stock minus the ticks of this supplement from the count day on (never below 0). An unknown stock stays unknown
 * (`null` is not 0); a stock with no count day is the number as it was written. A tick taken back is simply not there any more.
 */
export function stockLeft(s: Supplement, intakes: readonly SupplementIntake[]): number | undefined {
  if (s.stock === undefined) return undefined;
  const from = s.stockCountedOn;
  if (from === undefined) return s.stock;
  const taken = intakes.filter((i) => i.supplementId === s.id && i.day >= from).length;
  return taken > s.stock ? 0 : s.stock - taken;
}

/** The supplements with their stock replaced by the doses left now (and no count day): what every screen shows and every figure (days of stock, «low») is worked out from. */
export function withStockLeft(supplements: readonly Supplement[], intakes: readonly SupplementIntake[]): readonly Supplement[] {
  return supplements.map((s) => {
    const left = stockLeft(s, intakes);
    if (left === undefined) return s;
    // The count day goes: this stock is already net of the ticks, taking it again would take them off twice.
    return Object.fromEntries(Object.entries({ ...s, stock: left }).filter(([key]) => key !== "stockCountedOn")) as Supplement;
  });
}

/**
 * What to store when the person says «I have `declared` doses» on `day`: the count day, and the number as of the START of that day, so the
 * doses already ticked on that day (`ofThis`: the ticks of this supplement) are added back and a tick made later the same day still comes off.
 */
export function countStock(declared: number, day: IsoDate, ofThis: readonly SupplementIntake[]): Readonly<{ stock: number; stockCountedOn: IsoDate }> {
  return { stock: declared + ofThis.filter((i) => i.day >= day).length, stockCountedOn: day };
}

/** Doses per day on average: the times of a day times the share of weekdays. */
export function dosesPerDay(s: Supplement): number {
  return (s.times.length * (s.days.length === 0 ? 7 : s.days.length)) / 7;
}

/** How many days the stock lasts at the usual rate, or `null` when the stock is unknown or the supplement is paused (it uses none). */
export function daysOfStock(s: Supplement): number | null {
  if (s.stock === undefined || !s.active) return null;
  return s.stock / dosesPerDay(s);
}

export type StockState = { readonly kind: "unknown" } | { readonly kind: "paused" } | { readonly kind: "ok"; readonly days: number } | { readonly kind: "low"; readonly days: number } | { readonly kind: "empty" };

/** `empty` at 0 doses, `low` under {@link LOW_STOCK_DAYS} days, `unknown` without a count, `paused` when it is not being used. Days are rounded down: «3 days» means three full days. */
export function stockState(s: Supplement): StockState {
  if (s.stock === undefined) return { kind: "unknown" };
  if (s.stock === 0) return { kind: "empty" };
  const days = daysOfStock(s);
  if (days === null) return { kind: "paused" };
  const whole = days - (days % 1);
  return days < LOW_STOCK_DAYS ? { kind: "low", days: whole } : { kind: "ok", days: whole };
}

// ---------------------------------------------------------------------------------------------
// Adherence
// ---------------------------------------------------------------------------------------------

export type DaySupplementAdherence = Readonly<{ day: IsoDate; expected: number; taken: number }>;
export type SupplementAdherence = Readonly<{
  /** The days, oldest first, the last one is `now.day`. */
  days: readonly DaySupplementAdherence[];
  expected: number;
  taken: number;
  /** `taken / expected`, or `null` when nothing was expected (never 0 for «nothing to measure»). */
  ratio: number | null;
}>;

/**
 * The adherence of the last {@link SUPPLEMENT_ADHERENCE_DAYS} days ending on `now.day`: doses ticked over doses that were due. On today only the
 * doses whose time has come count as expected (a dose of the evening is not a miss in the morning), but a dose already ticked counts
 * as expected too, so the figure never goes above 1.
 */
export function supplementAdherence(supplements: readonly Supplement[], intakes: readonly SupplementIntake[], meals: MealTimes, now: Moment): SupplementAdherence {
  const days: DaySupplementAdherence[] = [];
  for (let back = SUPPLEMENT_ADHERENCE_DAYS - 1; back >= 0; back--) {
    const day = addDays(now.day, -back);
    const due = dosesOn(day, supplements, intakes, meals, now).filter((d) => d.intake !== null || d.status !== "upcoming");
    days.push({ day, expected: due.length, taken: due.filter((d) => d.intake !== null).length });
  }
  const expected = days.reduce((sum, d) => sum + d.expected, 0);
  const taken = days.reduce((sum, d) => sum + d.taken, 0);
  return { days, expected, taken, ratio: expected === 0 ? null : taken / expected };
}

// ---------------------------------------------------------------------------------------------
// Streak and misses
// ---------------------------------------------------------------------------------------------

/** The streak looks back at most this many days (a year): a number that is never read further. */
export const STREAK_MAX_DAYS = 365;

/** The doses of a day that are over and were not taken: what «not taken yesterday» lists. A day that is not over has none. */
export function missedOn(day: IsoDate, supplements: readonly Supplement[], intakes: readonly SupplementIntake[], meals: MealTimes, now: Moment): readonly Dose[] {
  return dosesOn(day, supplements, intakes, meals, now).filter((d) => d.status === "missed");
}

/**
 * The days in a row, ending today or yesterday, in which every dose due was taken (a tick taken afterwards counts). A day with nothing due is
 * skipped (it neither adds nor breaks); today counts only once all its doses are taken, and while some are still to come it neither adds nor
 * breaks, so a morning never shows a lost streak. Meant as a quiet number, not a score.
 */
export function supplementStreak(supplements: readonly Supplement[], intakes: readonly SupplementIntake[], meals: MealTimes, now: Moment): number {
  let streak = 0;
  for (let back = 0; back < STREAK_MAX_DAYS; back++) {
    const day = addDays(now.day, -back);
    const doses = dosesOn(day, supplements, intakes, meals, now);
    if (doses.length === 0) continue;
    if (doses.every((d) => d.intake !== null)) streak += 1;
    else if (back > 0) return streak;
  }
  return streak;
}
