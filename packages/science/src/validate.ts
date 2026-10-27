import type { Issue, IssueCode } from "./result";

/** 1 kcal = 4.184 kJ (thermochemical calorie), used by every energy formula. */
export const KJ_PER_KCAL = 4.184;

/** Collects every problem of an input instead of stopping at the first. */
export class Checker {
  readonly issues: Issue[] = [];

  add(field: string, code: IssueCode, message: string): void {
    this.issues.push({ field, code, message });
  }

  /** `null`, `NaN` and infinities are not numbers; they are never coerced to 0. Returns whether the value is usable. */
  finite(field: string, value: number): boolean {
    if (typeof value === "number" && Number.isFinite(value)) return true;
    this.add(field, "not_finite", `${field} must be a finite number`);
    return false;
  }

  range(field: string, value: number, min: number, max: number, unit: string): boolean {
    if (!this.finite(field, value)) return false;
    if (value >= min && value <= max) return true;
    this.add(field, "out_of_range", `${field} must be between ${min} and ${max} ${unit}, got ${value}`);
    return false;
  }

  /** Strictly positive and bounded above. */
  positive(field: string, value: number, max: number, unit: string): boolean {
    if (!this.finite(field, value)) return false;
    if (value > 0 && value <= max) return true;
    this.add(field, "out_of_range", `${field} must be greater than 0 and at most ${max} ${unit}, got ${value}`);
    return false;
  }

  integer(field: string, value: number, min: number, max: number): boolean {
    if (!this.finite(field, value)) return false;
    if (!Number.isInteger(value)) {
      this.add(field, "not_integer", `${field} must be an integer, got ${value}`);
      return false;
    }
    return this.range(field, value, min, max, "");
  }

  /** Height in metres: a value above 3 is almost surely centimetres. */
  heightMetres(field: string, value: number): boolean {
    if (!this.finite(field, value)) return false;
    if (value > 3) {
      this.add(field, "unit_suspect", `${field} is in metres; ${value} looks like centimetres`);
      return false;
    }
    return this.range(field, value, 1, 2.5, "m");
  }

  /** Height in centimetres: a value below 3 is almost surely metres. */
  heightCentimetres(field: string, value: number): boolean {
    if (!this.finite(field, value)) return false;
    if (value < 3) {
      this.add(field, "unit_suspect", `${field} is in centimetres; ${value} looks like metres`);
      return false;
    }
    return this.range(field, value, 100, 250, "cm");
  }

  weightKg(field: string, value: number): boolean {
    return this.range(field, value, 30, 300, "kg");
  }
}
