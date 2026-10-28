import { isIsoDate, type IsoDate } from "@sinew/domain";
import { parseDecimal } from "../checkin/format";
import { ageOn, HEIGHT_MAX_CM, HEIGHT_MIN_CM, OFFSET_LIMIT_KCAL, SEXES, type Profile, type SexChoice } from "./profile";

/** What the profile form holds, as typed. */
export interface ProfileValues {
  readonly sex: SexChoice | null;
  readonly birthDate: string;
  readonly height: string;
  readonly offset: string;
}

export type ProfileFieldError = "errSex" | "errBirth" | "errAdult" | "errHeight" | "errOffset";

export type ProfileValidation =
  | { readonly ok: true; readonly profile: Profile }
  | { readonly ok: false; readonly errors: Readonly<Partial<Record<"sex" | "birthDate" | "height" | "offset", ProfileFieldError>>> };

/** The ages the energy formula accepts (the science package refuses anything else). */
const AGE_MIN = 18;
const AGE_MAX = 100;

const SIGNED_INTEGER = /^[+\-−]?\d+$/;

/** An integer typed with a sign: "-300", "−300" (a real minus), "+150". */
function parseOffset(text: string): number | null {
  const trimmed = text.trim();
  if (!SIGNED_INTEGER.test(trimmed)) return null;
  const negative = trimmed.startsWith("-") || trimmed.startsWith("−");
  const digits = Number(trimmed.replace(/^[+\-−]/, ""));
  return (negative ? -digits : digits) || 0;
}

export function validateProfile(values: ProfileValues, today: IsoDate): ProfileValidation {
  const errors: { sex?: ProfileFieldError; birthDate?: ProfileFieldError; height?: ProfileFieldError; offset?: ProfileFieldError } = {};
  const sex = values.sex !== null && (SEXES as readonly string[]).includes(values.sex) ? values.sex : null;
  if (sex === null) errors.sex = "errSex";

  let birthDate: IsoDate | null = null;
  if (!isIsoDate(values.birthDate) || values.birthDate > today) errors.birthDate = "errBirth";
  else {
    const age = ageOn(values.birthDate, today);
    if (age === null) errors.birthDate = "errBirth";
    else if (age < AGE_MIN || age > AGE_MAX) errors.birthDate = "errAdult";
    else birthDate = values.birthDate;
  }

  const heightCm = parseDecimal(values.height);
  if (heightCm === null || heightCm < HEIGHT_MIN_CM || heightCm > HEIGHT_MAX_CM) errors.height = "errHeight";

  let energyOffsetKcal: number | undefined;
  if (values.offset.trim() !== "") {
    const offset = parseOffset(values.offset);
    if (offset === null || Math.abs(offset) > OFFSET_LIMIT_KCAL) errors.offset = "errOffset";
    else energyOffsetKcal = offset;
  }

  if (sex === null || birthDate === null || heightCm === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, profile: { sex, birthDate, heightCm, ...(energyOffsetKcal === undefined ? {} : { energyOffsetKcal }) } };
}
