import type { Provenance } from "@sinew/domain";

/** Identifies a registered formula (docs/SCIENTIFIC_METHODS.md). A new version never rewrites history. */
export interface Method {
  readonly id:
    | "SCI-EN-01" | "SCI-EN-02" | "SCI-EN-03" | "SCI-EN-04" | "SCI-EN-05" | "SCI-EN-06" | "SCI-EN-07"
    | "SCI-BC-01" | "SCI-BC-03" | "SCI-BC-04" | "SCI-BC-05" | "SCI-TR-02" | "SCI-TR-03";
  readonly version: 1;
}

export type Uncertainty =
  | { readonly kind: "sigma"; readonly sigma: number }
  | { readonly kind: "range"; readonly low: number; readonly high: number };

/** A physiological number: never bare, always with unit, provenance and the method that produced it. */
export interface Quantity<U extends string> {
  readonly value: number;
  readonly unit: U;
  readonly provenance: Provenance;
  readonly method: Method;
  readonly uncertainty?: Uncertainty;
  /** Declared when the registry says the estimate is weak (e.g. BIA, steps). */
  readonly confidence?: "low";
  /** Set when an input lies outside the population the equation was derived on. */
  readonly extrapolated?: true;
}

export type IssueCode =
  | "not_finite"
  | "out_of_range"
  | "unit_suspect"
  | "not_integer"
  | "insufficient_quality"
  | "beyond_half_marathon"
  | "method_disabled"
  /** A bundled source table failed its schema: the method is off, never guessed. */
  | "source_invalid";

export interface Issue {
  readonly field: string;
  readonly code: IssueCode;
  readonly message: string;
}

/** Invalid input yields issues, never a number. */
export type Result<T> =
  | { readonly status: "ok"; readonly value: T }
  | { readonly status: "invalid"; readonly issues: readonly Issue[] };

export function ok<T>(value: T): Result<T> {
  return { status: "ok", value };
}

export function invalid<T = never>(issues: readonly Issue[]): Result<T> {
  return { status: "invalid", issues };
}

export function quantity<U extends string>(
  value: number,
  unit: U,
  provenance: Provenance,
  method: Method,
  extra: { uncertainty?: Uncertainty; confidence?: "low"; extrapolated?: true } = {},
): Quantity<U> {
  return { value, unit, provenance, method, ...extra };
}
