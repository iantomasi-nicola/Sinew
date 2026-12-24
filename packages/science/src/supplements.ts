import { invalid, ok, range, type Method, type Range, type Result } from "./result";
import { Checker } from "./validate";

/*
  SCI-NU-06: the few supplements for which the IOC consensus (Maughan 2018) finds good evidence of a direct effect on performance, with the
  doses it gives. The app does the sum for the person's weight and never says to take one: food comes first, and every supplement carries
  a risk of contamination.
*/

const METHOD: Method = { id: "SCI-NU-06", version: 1 };

export const SUPPLEMENT_EVIDENCE_IDS = ["caffeine", "creatine", "nitrate", "beta-alanine", "bicarbonate"] as const;
export type SupplementEvidenceId = (typeof SUPPLEMENT_EVIDENCE_IDS)[number];

/** EFSA: a single dose up to 200 mg (about 3 mg/kg) and 400 mg a day raise no safety concern in healthy adults (not in pregnancy). */
export const CAFFEINE_SINGLE_SAFE_MG = 200;
export const CAFFEINE_DAILY_SAFE_MG = 400;

export interface SupplementDose {
  readonly id: SupplementEvidenceId;
  /** One dose, or the amount of a day when `per` is «day». */
  readonly dose: Range<"mg" | "g">;
  readonly per: "dose" | "day";
  /** Minutes before the effort; `null` when the effect comes from weeks of use, not from one dose. */
  readonly minutesBefore: { readonly low: number; readonly high: number } | null;
}

/** SCI-NU-06: the doses of the consensus for this body weight. */
export function supplementDoses(weightKg: number): Result<readonly SupplementDose[]> {
  const c = new Checker();
  c.weightKg("weightKg", weightKg);
  if (c.issues.length > 0) return invalid(c.issues);
  const kg = weightKg;
  return ok([
    { id: "caffeine", dose: range(3 * kg, 6 * kg, "mg", METHOD), per: "dose", minutesBefore: { low: 60, high: 60 } },
    { id: "creatine", dose: range(3, 5, "g", METHOD), per: "day", minutesBefore: null },
    { id: "nitrate", dose: range(310, 560, "mg", METHOD), per: "dose", minutesBefore: { low: 120, high: 180 } },
    { id: "beta-alanine", dose: range(0.065 * kg, 0.065 * kg, "g", METHOD), per: "day", minutesBefore: null },
    { id: "bicarbonate", dose: range(0.2 * kg, 0.4 * kg, "g", METHOD), per: "dose", minutesBefore: { low: 60, high: 150 } },
  ]);
}
