import type { Sex } from "./energy";
import { invalid, ok, quantity, type Quantity, type Result } from "./result";
import { Checker } from "./validate";

const METHOD = { id: "SCI-BC-01", version: 1 } as const;

/**
 * SCI-BC-01 (EXPERIMENTAL, off by default): FFM and body fat from BIA, Matias 2021 equation.
 * `enabled` is an explicit argument: this package holds no global switch, the caller owns the setting.
 * Height in cm, resistance at 50 kHz in ohm. The index is H^2/R (the abstract is ambiguous, see registry:
 * to be verified on the primary text before activation). Low confidence: the S400 measures foot-to-foot.
 */
export function ffmFromBia(
  input: {
    readonly sex: Sex;
    readonly weightKg: number;
    readonly heightCm: number;
    readonly resistanceOhm: number;
  },
  options: { readonly enabled: boolean },
): Result<{ readonly ffm: Quantity<"kg">; readonly bodyFat: Quantity<"%"> }> {
  if (options.enabled !== true) {
    return invalid([{ field: "enabled", code: "method_disabled", message: "SCI-BC-01 is experimental and switched off" }]);
  }
  const c = new Checker();
  if (input.sex !== "male" && input.sex !== "female") c.add("sex", "out_of_range", `sex must be "male" or "female"`);
  c.weightKg("weightKg", input.weightKg);
  c.heightCentimetres("heightCm", input.heightCm);
  c.range("resistanceOhm", input.resistanceOhm, 150, 1500, "ohm");
  if (c.issues.length > 0) return invalid(c.issues);
  const ffm =
    -2.261 + (0.327 * input.heightCm ** 2) / input.resistanceOhm + 0.525 * input.weightKg +
    5.462 * (input.sex === "male" ? 1 : 0);
  const bodyFat = ((input.weightKg - ffm) / input.weightKg) * 100;
  const extra = { confidence: "low" } as const;
  return ok({
    ffm: quantity(ffm, "kg", "estimated", METHOD, extra),
    bodyFat: quantity(bodyFat, "%", "estimated", METHOD, extra),
  });
}
