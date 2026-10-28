import { z } from "zod";
import { ACTIVITY_LEVELS, ATHLETE_SEXES, createAthleteProfile, isIsoDate, PROFILE_PROVENANCES, type AthleteProfile, type Result } from "@sinew/domain";
import { fail, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import type { CollectionSchemas, StoredRecord } from "./record";

/**
 * The bridge for the athlete profile (`profile`): ONE record per user, under a fixed id (the server keeps each user's
 * rows apart, so the same id never meets another person's profile). Two devices that both edit it converge on the later
 * write, like any other record.
 *
 * The data contract is the one the energy screen already writes (`sex`, `birthDate`, `heightCm`, `energyOffsetKcal`,
 * no `id` in the data), extended with fields that are all optional: `declaredAge` (instead of a birth date),
 * `heightProvenance` (`declared` when absent), `activityLevel`. A record written before this bridge reads unchanged.
 * Unknown is an absent field or `null`, never 0. Reading goes through `createAthleteProfile`, so a record that breaks its
 * rules is set aside on its own with a one-line error.
 */

export const PROFILE_COLLECTION = "profile";
/** The id of the one profile record. Fixed forever: it is the id the energy screen has been writing. */
export const ATHLETE_PROFILE_ID = "5e1f0000-0000-4000-8000-000000000001";

export const AthleteProfileDataSchema = z.object({
  id: z.literal(ATHLETE_PROFILE_ID).optional(),
  sex: z.enum(ATHLETE_SEXES).nullish(),
  birthDate: z.string().nullish(),
  declaredAge: z.object({ years: z.number(), on: z.string() }).nullish(),
  heightCm: z.number().nullish(),
  heightProvenance: z.enum(PROFILE_PROVENANCES).optional(),
  activityLevel: z.enum(ACTIVITY_LEVELS).nullish(),
  energyOffsetKcal: z.number().nullish(),
});

/** The data of the profile record; an unknown value is left out (not written as 0 or as a default). */
export function profileToData(profile: AthleteProfile): Json {
  const birth = profile.birth;
  return {
    id: ATHLETE_PROFILE_ID,
    ...(profile.sex === null ? {} : { sex: profile.sex.value }),
    ...(birth === null ? {} : birth.kind === "date" ? { birthDate: birth.date } : { declaredAge: { years: birth.years, on: birth.on } }),
    ...(profile.height === null ? {} : { heightCm: profile.height.value, heightProvenance: profile.height.provenance }),
    ...(profile.activityLevel === null ? {} : { activityLevel: profile.activityLevel.value }),
    ...(profile.energyOffsetKcal === null ? {} : { energyOffsetKcal: profile.energyOffsetKcal }),
  };
}

export function profileFromData(data: unknown): Result<AthleteProfile, string> {
  const parsed = parseWith(AthleteProfileDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const birthDate = raw.birthDate ?? null;
  if (birthDate !== null && !isIsoDate(birthDate)) return fail("birthDate", "not a real calendar date (YYYY-MM-DD)");
  const age = raw.declaredAge ?? null;
  const ageOn = age?.on ?? null;
  if (ageOn !== null && !isIsoDate(ageOn)) return fail("declaredAge.on", "not a real calendar date (YYYY-MM-DD)");
  const made = createAthleteProfile({
    sex: raw.sex ?? null,
    birthDate,
    declaredAge: age === null || ageOn === null ? null : { years: age.years, on: ageOn },
    heightCm: raw.heightCm ?? null,
    ...(raw.heightProvenance === undefined ? {} : { heightProvenance: raw.heightProvenance }),
    activityLevel: raw.activityLevel ?? null,
    energyOffsetKcal: raw.energyOffsetKcal ?? null,
  });
  return made.ok ? made : fail("profile", made.error);
}

export type ProfileLookup =
  | { readonly status: "missing" }
  | { readonly status: "invalid"; readonly reason: string }
  | { readonly status: "ok"; readonly profile: AthleteProfile };

/**
 * The profile among the records of the store: the live record under the fixed id. A deleted one is `missing`; one that
 * the domain refuses is `invalid` with its one-line reason (it stays in the store, nothing is rewritten).
 */
export function findAthleteProfile(records: readonly StoredRecord[]): ProfileLookup {
  const record = records.find((r) => r.collection === PROFILE_COLLECTION && r.id === ATHLETE_PROFILE_ID);
  if (record === undefined || record.deleted) return { status: "missing" };
  const read = profileFromData(record.data);
  return read.ok ? { status: "ok", profile: read.value } : { status: "invalid", reason: read.error };
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const PROFILE_COLLECTION_SCHEMAS: CollectionSchemas = {
  [PROFILE_COLLECTION]: viaFactory(profileFromData),
};
