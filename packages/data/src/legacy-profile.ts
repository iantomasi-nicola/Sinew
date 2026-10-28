import { createAthleteProfile, type AthleteSex, type IsoDate } from "@sinew/domain";
import { dayOf, entriesOf, field, isObj, numberOf, sub, type Obj } from "./legacy-read";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { ATHLETE_PROFILE_ID, profileToData } from "./profile-records";

/**
 * The athlete profile of the old Engine: `settings.fit.profile = { sex: "Male"|"Female", dob: "YYYY-MM-DD"|"", height: cm, ... }`.
 * Sex, birth date and height become the one Sinew profile (fixed id), declared by the person. The other fields of that
 * object (name, starting weight, body fat, max heart rate) stay with the rest of the settings in the quarantine.
 *
 * The old Engine filled a new profile with defaults (`sex: "Male"`, `height: 175`, `dob: ""`) before the person typed
 * anything. A profile still equal to those defaults is not imported: a default is not a declaration (null is not 0).
 * Each field is read on its own: an unreadable value goes to the quarantine with its path and the others are kept.
 */

/** The fields of the old profile read here; they are removed from the settings payload that goes to the quarantine. */
export const LEGACY_PROFILE_FIELDS = ["sex", "dob", "height"] as const;

/** The profile data fields those three become (for the parity count). */
export const LEGACY_PROFILE_DATA_FIELDS = ["sex", "birthDate", "heightCm"] as const;

const LEGACY_SEX: Readonly<Record<string, AthleteSex>> = { Male: "male", Female: "female" };
const DEFAULT_SEX = "Male";
const DEFAULT_HEIGHT_CM = 175;

const PATH = "settings/fit/profile";

/** The old profile object, or undefined when the settings hold none. */
export function legacyProfileOf(settings: unknown): Obj | undefined {
  const profile = sub(sub(settings, "fit"), "profile");
  return isObj(profile) ? profile : undefined;
}

/** Whether a value counts as "not typed" in the old profile form: absent, null, empty text or 0. */
const blank = (value: unknown): boolean => value === undefined || value === null || value === "" || value === 0;

/** How many of the read fields the old Engine would show as typed (the parity count). */
export function legacyProfileShown(settings: unknown): number {
  const p = legacyProfileOf(settings);
  if (p === undefined || isDefault(p)) return 0;
  return LEGACY_PROFILE_FIELDS.filter((k) => !blank(field(p, k))).length;
}

function isDefault(p: Obj): boolean {
  return field(p, "sex") === DEFAULT_SEX && numberOf(field(p, "height")) === DEFAULT_HEIGHT_CM && blank(field(p, "dob"));
}

export function importProfile(b: LegacyPlanBuilder, settings: unknown): void {
  const p = legacyProfileOf(settings);
  if (p === undefined) return;
  if (isDefault(p)) {
    b.skip(PATH, "the old Engine's default profile (Male, 175 cm, no birth date), never typed by the person: not a declaration");
    return;
  }

  let sex: AthleteSex | null = null;
  const rawSex = field(p, "sex");
  if (!blank(rawSex)) {
    const mapped = typeof rawSex === "string" ? LEGACY_SEX[rawSex] : undefined;
    if (mapped === undefined) b.quarantined(`${PATH}#sex`, "not Male or Female", rawSex);
    else sex = mapped;
  }

  let birthDate: IsoDate | null = null;
  const rawDob = field(p, "dob");
  if (!blank(rawDob)) {
    const day = dayOf(rawDob);
    if (day === null) b.quarantined(`${PATH}#dob`, "not a calendar day (YYYY-MM-DD)", rawDob);
    else birthDate = day;
  }

  let heightCm: number | null = null;
  const rawHeight = field(p, "height");
  if (!blank(rawHeight)) {
    const cm = numberOf(rawHeight);
    const checked = cm === null ? null : createAthleteProfile({ heightCm: cm });
    if (cm === null || checked === null || !checked.ok) b.quarantined(`${PATH}#height`, "not a height in cm between 100 and 250", rawHeight);
    else heightCm = cm;
  }

  if (sex === null && birthDate === null && heightCm === null) return;
  const made = createAthleteProfile({ sex, birthDate, heightCm, heightProvenance: "declared" });
  if (!made.ok) {
    b.quarantined(PATH, `profile: ${made.error}`, Object.fromEntries(entriesOf(p).filter(([k]) => (LEGACY_PROFILE_FIELDS as readonly string[]).includes(k))));
    return;
  }
  b.add("profile", PATH, profileToData(made.value), p, ATHLETE_PROFILE_ID);
}
