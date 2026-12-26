import { invalid, ok, quantity, range, type Method, type Quantity, type Range, type Result } from "./result";
import { Checker } from "./validate";

/*
  SCI-NU-01: daily protein for people who train. 1.6 g per kg of body weight per day, shown with the interval 1.4-2.0 (Morton 2018,
  PMID 28698222: no further gain in fat-free mass above 1.62 g/kg/d; Jäger 2017, PMID 28642676: 1.4-2.0 for most athletes).
  In a calorie deficit the registry shows NO number yet (the denominator, body weight or lean mass, is not decided for the app),
  so the function says «withheld» instead of guessing. The target is a derived rule, not a measurement.
*/

const METHOD: Method = { id: "SCI-NU-01", version: 1 };

export const PROTEIN_G_PER_KG = 1.6;
export const PROTEIN_LOW_G_PER_KG = 1.4;
export const PROTEIN_HIGH_G_PER_KG = 2.0;

export interface ProteinInput {
  readonly weightKg: number;
  /** The person's energy target is below their need: the registry shows no protein number then. */
  readonly inCalorieDeficit: boolean;
}

export type ProteinTarget =
  | { readonly status: "shown"; readonly perDay: Quantity<"g/d">; readonly interval: Range<"g/d"> }
  | { readonly status: "withheld"; readonly reason: "calorie-deficit" };

export function proteinTarget(input: ProteinInput): Result<ProteinTarget> {
  const c = new Checker();
  c.weightKg("weightKg", input.weightKg);
  if (c.issues.length > 0) return invalid(c.issues);
  if (input.inCalorieDeficit) return ok({ status: "withheld", reason: "calorie-deficit" });
  const low = PROTEIN_LOW_G_PER_KG * input.weightKg;
  const high = PROTEIN_HIGH_G_PER_KG * input.weightKg;
  return ok({
    status: "shown",
    perDay: quantity(PROTEIN_G_PER_KG * input.weightKg, "g/d", "derived", METHOD, { uncertainty: { kind: "range", low, high } }),
    interval: range(low, high, "g/d", METHOD),
  });
}
