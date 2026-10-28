import type { Json, StoredRecord } from "@sinew/data";
import { isIsoDate, type IsoDate } from "@sinew/domain";
import { z } from "zod";

/**
 * The profile the energy formulas need (sex, birth date, height) and the person's own energy goal.
 *
 * There is no profile collection in `@sinew/data` yet (backlog SNW-310), so this screen owns a small one: a single
 * record with a fixed id, validated here with Zod on the way in and on the way out. Two devices that both save it
 * converge on the later write, like any other record. When `@sinew/data` gets the bridge, this file moves there.
 */
export const PROFILE_COLLECTION = "profile";
export const PROFILE_ID = "5e1f0000-0000-4000-8000-000000000001";

export const SEXES = ["male", "female"] as const;
export type SexChoice = (typeof SEXES)[number];

/** Bounds a person can type: the same ones the science package enforces, so a profile that saves can always be used. */
export const HEIGHT_MIN_CM = 100;
export const HEIGHT_MAX_CM = 250;
/** The energy goal is a distance from the daily need, in kcal; a person's own choice, not a physiological value. */
export const OFFSET_LIMIT_KCAL = 1500;

const DaySchema = z.string().refine(isIsoDate, "not a real calendar date (YYYY-MM-DD)");

export const ProfileSchema = z.object({
  sex: z.enum(SEXES),
  birthDate: DaySchema,
  heightCm: z.number().min(HEIGHT_MIN_CM).max(HEIGHT_MAX_CM),
  /** kcal per day above (+) or below (-) the daily need; absent while the person has not chosen. */
  energyOffsetKcal: z.number().int().min(-OFFSET_LIMIT_KCAL).max(OFFSET_LIMIT_KCAL).optional(),
});

export type Profile = Readonly<{
  sex: SexChoice;
  birthDate: IsoDate;
  heightCm: number;
  energyOffsetKcal?: number;
}>;

export type ProfileRead = { readonly status: "missing" } | { readonly status: "invalid"; readonly reason: string } | { readonly status: "ok"; readonly profile: Profile };

export function readProfile(records: readonly StoredRecord[]): ProfileRead {
  const record = records.find((r) => r.id === PROFILE_ID);
  if (record === undefined) return { status: "missing" };
  const parsed = ProfileSchema.safeParse(record.data);
  if (!parsed.success) return { status: "invalid", reason: parsed.error.issues[0]?.message ?? "invalid" };
  const p = parsed.data;
  if (!isIsoDate(p.birthDate)) return { status: "invalid", reason: "birthDate" };
  return {
    status: "ok",
    profile: { sex: p.sex, birthDate: p.birthDate, heightCm: p.heightCm, ...(p.energyOffsetKcal === undefined ? {} : { energyOffsetKcal: p.energyOffsetKcal }) },
  };
}

export function profileToData(profile: Profile): Json {
  return {
    sex: profile.sex,
    birthDate: profile.birthDate,
    heightCm: profile.heightCm,
    ...(profile.energyOffsetKcal === undefined ? {} : { energyOffsetKcal: profile.energyOffsetKcal }),
  };
}

/** Whole years completed on `today` (the birthday counts on its day). `null` for a birth date in the future. */
export function ageOn(birthDate: IsoDate, today: IsoDate): number | null {
  if (birthDate > today) return null;
  let years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  if (today.slice(5) < birthDate.slice(5)) years -= 1;
  // A 29 February birthday is reached on 1 March in a common year: the string comparison above already says so.
  return years;
}
