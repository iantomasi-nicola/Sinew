import { isIsoDate, type IsoDate } from "./calendar";
import { err, ok, type Result } from "./result";

/**
 * The athlete profile: the few facts about the person that the energy equations of the scientific registry take as
 * input (height, age, sex: SCI-EN-01) plus the activity level the person declares, and the person's own energy goal.
 * One profile per user. Every field may be unknown (`null`), and unknown is never 0 nor a default: a profile that was
 * never filled says so, it does not pretend to be a 175 cm man.
 *
 * No formula lives here. The declared activity level is a label the person chose, with no factor attached: the
 * registry rejects a fixed NEAT per level (SCI-EN-05, alternatives) and has no adopted activity-factor table.
 * Age is read on a day the caller gives: the domain never reads the clock.
 */

/** How a profile value was obtained: measured (a stadiometer), declared by the person, or estimated. */
export const PROFILE_PROVENANCES = ["measured", "declared", "estimated"] as const;
export type ProfileProvenance = (typeof PROFILE_PROVENANCES)[number];

export function isProfileProvenance(value: unknown): value is ProfileProvenance {
  return typeof value === "string" && (PROFILE_PROVENANCES as readonly string[]).includes(value);
}

/** The sex the RMR equation takes (SCI-EN-01 is derived on male and female athletes only). */
export const ATHLETE_SEXES = ["male", "female"] as const;
export type AthleteSex = (typeof ATHLETE_SEXES)[number];

/**
 * The activity level the person declares about their usual week. A closed list of labels, ordered from least to most
 * active; no number is attached to any of them (see the module comment).
 */
export const ACTIVITY_LEVELS = ["sedentary", "light", "moderate", "high", "very-high"] as const;
export type ActivityLevel = (typeof ACTIVITY_LEVELS)[number];

/** Heights a person can have, in cm: the same bounds the energy screen and `@sinew/science` (1–2.5 m) accept. */
export const PROFILE_HEIGHT_MIN_CM = 100;
export const PROFILE_HEIGHT_MAX_CM = 250;
/** Oldest declared age accepted, in whole years. */
export const PROFILE_AGE_MAX_YEARS = 120;
/** The energy goal is a distance from the daily need in kcal: the person's choice, bounded like the energy screen. */
export const PROFILE_ENERGY_OFFSET_LIMIT_KCAL = 1500;

export type ProfileError =
  | "invalid-sex"
  | "invalid-height"
  | "invalid-height-provenance"
  | "invalid-birth-date"
  | "invalid-age"
  | "invalid-age-day"
  | "birth-date-and-age"
  | "age-before-birth"
  | "invalid-activity-level"
  | "invalid-energy-offset";

/** A value with where it comes from. */
export type ProfileReading<T, P extends ProfileProvenance> = Readonly<{ value: T; provenance: P }>;

/** When the person was born: a date (exact), or an age declared on a given day (a one-year window of birth dates). */
export type AthleteBirth =
  | Readonly<{ kind: "date"; date: IsoDate; provenance: "declared" }>
  | Readonly<{ kind: "age"; years: number; on: IsoDate; provenance: "declared" }>;

export type AthleteProfile = Readonly<{
  sex: ProfileReading<AthleteSex, "declared"> | null;
  birth: AthleteBirth | null;
  /** Centimetres. */
  height: (ProfileReading<number, ProfileProvenance> & Readonly<{ unit: "cm" }>) | null;
  activityLevel: ProfileReading<ActivityLevel, "declared"> | null;
  /** kcal/d above (+) or below (-) the daily need; `null` while the person has not chosen (not the same as 0). */
  energyOffsetKcal: number | null;
}>;

export type AthleteProfileInput = Readonly<{
  sex?: AthleteSex | null;
  /** Give the birth date OR a declared age, never both. */
  birthDate?: IsoDate | null;
  declaredAge?: Readonly<{ years: number; on: IsoDate }> | null;
  heightCm?: number | null;
  /** How the height was obtained; `declared` when not given. */
  heightProvenance?: ProfileProvenance;
  activityLevel?: ActivityLevel | null;
  energyOffsetKcal?: number | null;
}>;

const isWholeNumber = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/** Builds a profile; every field is optional and an absent field stays unknown. */
export function createAthleteProfile(input: AthleteProfileInput): Result<AthleteProfile, ProfileError> {
  const sex = input.sex ?? null;
  if (sex !== null && !(ATHLETE_SEXES as readonly string[]).includes(sex)) return err("invalid-sex");

  const heightCm = input.heightCm ?? null;
  if (heightCm !== null && (typeof heightCm !== "number" || !Number.isFinite(heightCm) || heightCm < PROFILE_HEIGHT_MIN_CM || heightCm > PROFILE_HEIGHT_MAX_CM)) return err("invalid-height");
  const heightProvenance = input.heightProvenance ?? "declared";
  if (!isProfileProvenance(heightProvenance)) return err("invalid-height-provenance");

  const birthDate = input.birthDate ?? null;
  const declaredAge = input.declaredAge ?? null;
  if (birthDate !== null && declaredAge !== null) return err("birth-date-and-age");
  let birth: AthleteBirth | null = null;
  if (birthDate !== null) {
    if (!isIsoDate(birthDate)) return err("invalid-birth-date");
    birth = Object.freeze({ kind: "date" as const, date: birthDate, provenance: "declared" as const });
  } else if (declaredAge !== null) {
    if (!isWholeNumber(declaredAge.years) || declaredAge.years < 0 || declaredAge.years > PROFILE_AGE_MAX_YEARS) return err("invalid-age");
    if (!isIsoDate(declaredAge.on)) return err("invalid-age-day");
    birth = Object.freeze({ kind: "age" as const, years: declaredAge.years, on: declaredAge.on, provenance: "declared" as const });
  }

  const activityLevel = input.activityLevel ?? null;
  if (activityLevel !== null && !(ACTIVITY_LEVELS as readonly string[]).includes(activityLevel)) return err("invalid-activity-level");

  const offset = input.energyOffsetKcal ?? null;
  if (offset !== null && (!isWholeNumber(offset) || offset > PROFILE_ENERGY_OFFSET_LIMIT_KCAL || offset < -PROFILE_ENERGY_OFFSET_LIMIT_KCAL)) return err("invalid-energy-offset");

  return ok(Object.freeze({
    sex: sex === null ? null : Object.freeze({ value: sex, provenance: "declared" as const }),
    birth,
    height: heightCm === null ? null : Object.freeze({ value: heightCm, unit: "cm" as const, provenance: heightProvenance }),
    activityLevel: activityLevel === null ? null : Object.freeze({ value: activityLevel, provenance: "declared" as const }),
    energyOffsetKcal: offset,
  }));
}

/** The age on a day. `minYears === maxYears` when it is known exactly; a declared age leaves a window of one year. */
export type AthleteAge = Readonly<{
  minYears: number;
  maxYears: number;
  /** `declared` when exact (from a declared birth date, or on the very day the age was declared); otherwise `estimated`. */
  provenance: Extract<ProfileProvenance, "declared" | "estimated">;
}>;

const monthDay = (d: IsoDate): string => d.slice(5);
const yearOf = (d: IsoDate): number => Number(d.slice(0, 4));

/**
 * Whole years completed from `birth` to `day` (the birthday counts on its day; a 29 February birthday is reached on
 * 1 March in a common year). `null` when `day` is before `birth`.
 */
export function completedYears(birth: IsoDate, day: IsoDate): number | null {
  if (day < birth) return null;
  return yearOf(day) - yearOf(birth) - (monthDay(day) < monthDay(birth) ? 1 : 0);
}

/**
 * The age on `day`, or `null` when the profile has no birth date nor age, or when `day` is before the birth (for a
 * declared age: before the latest birth date compatible with it).
 *
 * A declared age `A` on day `D` means the birth date is one of the year of dates for which `completedYears(b, D) = A`.
 * With `k` the calendar years from `D` to `day`, the age on `day` is `A + k`, minus one when some candidate's birthday
 * falls between `day` and `D` in the year (not reached yet), plus one when some falls between `D` and `day` (already
 * passed); exactly `A + k` on the same month and day. The only month-day that may not exist is 29 February. The test
 * checks this against every candidate birth date.
 */
export function athleteAgeOn(profile: AthleteProfile, day: IsoDate): Result<AthleteAge | null, "invalid-day"> {
  if (!isIsoDate(day)) return err("invalid-day");
  const birth = profile.birth;
  if (birth === null) return ok(null);
  if (birth.kind === "date") {
    const years = completedYears(birth.date, day);
    return ok(years === null ? null : Object.freeze({ minYears: years, maxYears: years, provenance: "declared" as const }));
  }
  // The latest compatible birth date is `on` moved back `years` years: before it, some candidates are not born yet.
  // A 29 February that does not exist in that year is 28 February (someone born then has completed the years on the 29th).
  const back = `${String(yearOf(birth.on) - birth.years).padStart(4, "0")}-${monthDay(birth.on)}`;
  const latestBirth = isIsoDate(back) ? back : `${back.slice(0, 4)}-02-28`;
  if (day < latestBirth) return ok(null);
  const k = yearOf(day) - yearOf(birth.on);
  const min = birth.years + k - (someBirthday(monthDay(day), monthDay(birth.on), yearOf(birth.on) - birth.years) ? 1 : 0);
  const max = birth.years + k + (someBirthday(monthDay(birth.on), monthDay(day), yearOf(birth.on) - birth.years - 1) ? 1 : 0);
  return ok(Object.freeze({ minYears: min, maxYears: max, provenance: min === max ? ("declared" as const) : ("estimated" as const) }));
}

/**
 * Whether a person can be born on a month-day after `from` and up to `to` (both `MM-DD`) in `year`. Every such month-day
 * exists in every year except 29 February, which exists only in leap years: it matters when it is the only one.
 */
function someBirthday(from: string, to: string, year: number): boolean {
  if (!(from < to)) return false;
  if (from === "02-28" && to === "02-29") return isIsoDate(`${String(year).padStart(4, "0")}-02-29`);
  return true;
}

export type RestingInputs = Readonly<{ sex: AthleteSex; heightM: number; ageYears: number }>;
export type RestingInputsError = "missing-sex" | "missing-height" | "missing-age" | "age-uncertain" | "invalid-day";

/**
 * The profile part of the RMR equation's input (SCI-EN-01: sex, height in metres, age in whole years) on `day`.
 * Nothing is assumed: a missing value says which one, and an age known only within a one-year window is
 * `age-uncertain` (the caller may show the window from `athleteAgeOn`; it is not rounded here).
 * The ranges the equation accepts are checked by `@sinew/science`, not here.
 */
export function restingInputsOn(profile: AthleteProfile, day: IsoDate): Result<RestingInputs, RestingInputsError> {
  const age = athleteAgeOn(profile, day);
  if (!age.ok) return age;
  if (profile.sex === null) return err("missing-sex");
  if (profile.height === null) return err("missing-height");
  if (age.value === null) return err("missing-age");
  if (age.value.minYears !== age.value.maxYears) return err("age-uncertain");
  return ok(Object.freeze({ sex: profile.sex.value, heightM: profile.height.value / 100, ageYears: age.value.minYears }));
}
