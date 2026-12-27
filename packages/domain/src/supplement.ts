import { isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * Supplements: what the person takes (a definition: name, dose, when, which days) and what they actually took (an intake: a day, a
 * definition and the moment of the day it belongs to). Two different things, like planned and eaten food: the intake never changes
 * the definition, and a definition that is edited or paused never rewrites the past intakes.
 *
 * A TIME of the day is written as a token, because it is either a clock time or a moment tied to the person's usual meals, so a
 * changed lunch hour moves every supplement «after lunch» with it:
 *  - `HH:MM`        a clock time, 24 h (`08:00`)
 *  - `~b` `~l` `~d` at breakfast, lunch, dinner;  `~b+` `~l+` `~d+` after it;  `~bed` before bed.
 * Weekdays are numbered 0 = Monday ... 6 = Sunday (ISO order); an empty list means every day.
 */
export type SupplementError =
  | "invalid-id"
  | "invalid-name"
  | "invalid-dose"
  | "invalid-times"
  | "invalid-days"
  | "invalid-stock"
  | "invalid-since"
  | "invalid-supplement"
  | "invalid-day"
  | "invalid-slot"
  | "invalid-taken";

export const SUPPLEMENT_MAX_TIMES = 8;
export const SUPPLEMENT_MAX_STOCK = 100_000;
/** Moments tied to the meals, as tokens. */
export const SUPPLEMENT_MEAL_TOKENS = ["~b", "~b+", "~l", "~l+", "~d", "~d+", "~bed"] as const;
export type SupplementMealToken = (typeof SUPPLEMENT_MEAL_TOKENS)[number];

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A time token: a clock time `HH:MM` or one of the meal tokens. */
export function isSupplementTime(value: unknown): value is string {
  return typeof value === "string" && (CLOCK.test(value) || (SUPPLEMENT_MEAL_TOKENS as readonly string[]).includes(value));
}

export type Supplement = Readonly<{
  id: string;
  name: string;
  /** What one dose is, as the person writes it («5 g», «1 capsule», «2000 IU»). Free text on purpose: it is a label, not a quantity. */
  dose?: string;
  /** Distinct time tokens, 1 to 8, sorted. */
  times: readonly string[];
  /** Weekdays 0..6 (0 = Monday); empty = every day. Sorted, distinct. */
  days: readonly number[];
  /** Doses left, when the person counts them; unknown is `undefined`, never 0. */
  stock?: number;
  /**
   * The day the stock was counted: `stock` is what was left at the START of that day, and every tick from that day on comes off it
   * (`stockLeft`). Without it the stock is a plain number. The stock is derived from the ticks, never written at each tick, so two
   * devices that tick offline cannot lose a dose.
   */
  stockCountedOn?: IsoDate;
  withFood: boolean;
  /** A paused supplement is kept (with its history) but not due. */
  active: boolean;
  /** First day it is due; before it nothing is expected. */
  since?: IsoDate;
}>;

export type SupplementInput = Readonly<{
  id: string;
  name: string;
  dose?: string;
  times: readonly string[];
  days?: readonly number[];
  stock?: number;
  stockCountedOn?: IsoDate;
  withFood?: boolean;
  active?: boolean;
  since?: IsoDate;
}>;

export function createSupplement(input: SupplementInput): Result<Supplement, SupplementError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (typeof input.name !== "string" || input.name.trim() === "" || input.name.trim().length > 80) return err("invalid-name");
  const dose = input.dose === undefined ? undefined : typeof input.dose === "string" ? input.dose.trim() : null;
  if (dose === null || (dose !== undefined && dose.length > 60)) return err("invalid-dose");
  if (!Array.isArray(input.times) || input.times.length < 1 || input.times.length > SUPPLEMENT_MAX_TIMES || !input.times.every(isSupplementTime)) return err("invalid-times");
  const days = input.days ?? [];
  if (!Array.isArray(days) || days.length > 7 || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return err("invalid-days");
  const stock = input.stock;
  if (stock !== undefined && (typeof stock !== "number" || !Number.isInteger(stock) || stock < 0 || stock > SUPPLEMENT_MAX_STOCK)) return err("invalid-stock");
  if (input.since !== undefined && !isIsoDate(input.since)) return err("invalid-since");
  if (input.stockCountedOn !== undefined && (stock === undefined || !isIsoDate(input.stockCountedOn))) return err("invalid-stock");
  return ok(
    Object.freeze({
      id: input.id,
      name: input.name.trim(),
      ...(dose === undefined || dose === "" ? {} : { dose }),
      times: Object.freeze([...new Set(input.times)].sort()),
      days: Object.freeze([...new Set(days)].sort((a, b) => a - b)),
      ...(stock === undefined ? {} : { stock }),
      ...(input.stockCountedOn === undefined ? {} : { stockCountedOn: input.stockCountedOn }),
      withFood: input.withFood === true,
      active: input.active !== false,
      ...(input.since === undefined ? {} : { since: input.since }),
    }),
  );
}

/** When it was taken: the clock time of the tick, or `late` (ticked afterwards for a past day, the moment not known). */
export const SUPPLEMENT_LATE = "late";

export type SupplementIntake = Readonly<{
  id: string;
  supplementId: string;
  day: IsoDate;
  /** The time token of the definition this tick belongs to. */
  slot: string;
  /** `HH:MM` or `late`. */
  takenAt: string;
}>;

export type SupplementIntakeInput = SupplementIntake;

export function createSupplementIntake(input: SupplementIntakeInput): Result<SupplementIntake, SupplementError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (typeof input.supplementId !== "string" || input.supplementId.trim() === "") return err("invalid-supplement");
  if (typeof input.day !== "string" || !isIsoDate(input.day)) return err("invalid-day");
  if (!isSupplementTime(input.slot)) return err("invalid-slot");
  if (typeof input.takenAt !== "string" || !(CLOCK.test(input.takenAt) || input.takenAt === SUPPLEMENT_LATE)) return err("invalid-taken");
  return ok(Object.freeze({ id: input.id, supplementId: input.supplementId, day: input.day, slot: input.slot, takenAt: input.takenAt }));
}
