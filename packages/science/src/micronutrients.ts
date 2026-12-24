import { MICRO_KEYS, MICRO_UNITS, type MicroKey, type MicroUnit } from "@sinew/domain";
import type { Sex } from "./energy";
import { invalid, ok, type Method, type Result } from "./result";
import { Checker } from "./validate";

/*
  SCI-NU-04: the European dietary reference values for adults (EFSA), as published. Every number is a transcription of the summary
  report (doi 10.2903/sp.efsa.2017.e15121), checked against EFSA's own «DRV Finder» data; each nutrient names its opinion in the EFSA Journal.
  Not for minors, pregnancy or lactation: those rows are not here, and the function refuses an age under 18.
*/

const METHOD: Method = { id: "SCI-NU-04", version: 1 };

/** `PRI`: covers almost everyone (97.5 %). `AI`: an intake observed as adequate, used when a requirement could not be set: weaker. */
export type ReferenceKind = "PRI" | "AI";
/** Why the reference is a range for this person: something the app does not know decides within it. */
export type RangeReason = "phytate" | "menopause" | "age";

export interface MicroReferenceValue {
  readonly key: MicroKey;
  readonly unit: MicroUnit;
  readonly kind: ReferenceKind;
  readonly low: number;
  readonly high: number;
  readonly rangeReason?: RangeReason;
  /** Tolerable upper level for the intake from ALL sources. Absent when EFSA set none, or set it only for supplements or for one form of the nutrient. */
  readonly upper?: number;
  /** DOI of the opinion that set the value. */
  readonly doi: string;
  readonly method: Method;
}

interface Row {
  readonly kind: ReferenceKind;
  readonly male: number;
  readonly female: number;
  readonly doi: string;
  readonly upper?: number;
}

/* Zinc (phytate), calcium (age) and iron (menopause) have their own rule below; their row holds the plain value. */
const TABLE: Readonly<Record<MicroKey, Row>> = {
  calcium: { kind: "PRI", male: 950, female: 950, upper: 2500, doi: "10.2903/j.efsa.2015.4101" },
  iron: { kind: "PRI", male: 11, female: 16, doi: "10.2903/j.efsa.2015.4254" },
  magnesium: { kind: "AI", male: 350, female: 300, doi: "10.2903/j.efsa.2015.4186" },
  potassium: { kind: "AI", male: 3500, female: 3500, doi: "10.2903/j.efsa.2016.4592" },
  zinc: { kind: "PRI", male: 9.4, female: 7.5, upper: 25, doi: "10.2903/j.efsa.2014.3844" },
  phosphorus: { kind: "AI", male: 550, female: 550, doi: "10.2903/j.efsa.2015.4185" },
  copper: { kind: "AI", male: 1.6, female: 1.3, upper: 5, doi: "10.2903/j.efsa.2015.4253" },
  iodine: { kind: "AI", male: 150, female: 150, upper: 600, doi: "10.2903/j.efsa.2014.3660" },
  selenium: { kind: "AI", male: 70, female: 70, upper: 255, doi: "10.2903/j.efsa.2014.3846" },
  vitaminA: { kind: "PRI", male: 750, female: 650, doi: "10.2903/j.efsa.2015.4028" },
  vitaminC: { kind: "PRI", male: 110, female: 95, doi: "10.2903/j.efsa.2013.3418" },
  vitaminD: { kind: "AI", male: 15, female: 15, upper: 100, doi: "10.2903/j.efsa.2016.4547" },
  vitaminE: { kind: "AI", male: 13, female: 11, upper: 300, doi: "10.2903/j.efsa.2015.4149" },
  vitaminK: { kind: "AI", male: 70, female: 70, doi: "10.2903/j.efsa.2017.4780" },
  vitaminB2: { kind: "PRI", male: 1.6, female: 1.6, doi: "10.2903/j.efsa.2017.4919" },
  vitaminB6: { kind: "PRI", male: 1.7, female: 1.6, upper: 12, doi: "10.2903/j.efsa.2016.4485" },
  folate: { kind: "PRI", male: 330, female: 330, doi: "10.2903/j.efsa.2014.3893" },
  vitaminB12: { kind: "AI", male: 4, female: 4, doi: "10.2903/j.efsa.2015.4150" },
};

/** Zinc at the two ends of the phytate intakes EFSA considered (300 and 1200 mg a day). */
const ZINC = { male: { low: 9.4, high: 16.3 }, female: { low: 7.5, high: 12.7 } } as const;
const CALCIUM_YOUNG = 1000;
const CALCIUM_YOUNG_UNTIL = 25;
/** Iron after the menopause. EFSA's own tool offers that row from 40 years: from there on the app does not know which one applies. */
const IRON_POSTMENOPAUSAL = 11;
const IRON_UNSURE_FROM = 40;

export interface MicroPerson {
  readonly sex: Sex;
  /** The age as known: the same number twice when it is exact. */
  readonly minYears: number;
  readonly maxYears: number;
}

const MIN_ADULT = 18;
const MAX_AGE = 120;

function bounds(key: MicroKey, p: MicroPerson): { readonly low: number; readonly high: number; readonly rangeReason?: RangeReason } {
  const plain = TABLE[key][p.sex];
  if (key === "zinc") return { ...ZINC[p.sex], rangeReason: "phytate" };
  if (key === "calcium") {
    if (p.maxYears < CALCIUM_YOUNG_UNTIL) return { low: CALCIUM_YOUNG, high: CALCIUM_YOUNG };
    if (p.minYears < CALCIUM_YOUNG_UNTIL) return { low: plain, high: CALCIUM_YOUNG, rangeReason: "age" };
  }
  if (key === "iron" && p.sex === "female" && p.maxYears >= IRON_UNSURE_FROM) return { low: IRON_POSTMENOPAUSAL, high: plain, rangeReason: "menopause" };
  return { low: plain, high: plain };
}

/** SCI-NU-04: the reference of every micronutrient for an adult. Refuses under 18 (the tables for minors are not adopted). */
export function microReferences(person: MicroPerson): Result<readonly MicroReferenceValue[]> {
  const c = new Checker();
  c.range("minYears", person.minYears, MIN_ADULT, MAX_AGE, "years");
  c.range("maxYears", person.maxYears, MIN_ADULT, MAX_AGE, "years");
  if (c.issues.length === 0 && person.minYears > person.maxYears) c.add("minYears", "out_of_range", "minYears must not be above maxYears");
  if (c.issues.length > 0) return invalid(c.issues);
  return ok(
    MICRO_KEYS.map((key) => {
      const row = TABLE[key];
      return { key, unit: MICRO_UNITS[key], kind: row.kind, ...bounds(key, person), ...(row.upper === undefined ? {} : { upper: row.upper }), doi: row.doi, method: METHOD };
    }),
  );
}

/** Vitamin A in µg of retinol equivalents (EFSA): retinol + β-carotene ÷ 6 + the other provitamin A carotenoids ÷ 12. Not the «RAE» of the American tables (÷ 12 and ÷ 24). */
export function retinolEquivalents(retinolUg: number, betaCaroteneUg: number, otherCarotenoidsUg: number): number {
  return retinolUg + betaCaroteneUg / 6 + otherCarotenoidsUg / 12;
}
