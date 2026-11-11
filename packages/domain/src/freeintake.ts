import type { NutrientAmounts } from "./nutrition";
import { err, ok, type Result } from "./result";

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export type FreeIntakeError = "invalid-free-intake";

/** Where the numbers of a free-energy entry come from: typed by the person (from a label, a menu), or their own estimate. */
export const FREE_INTAKE_SOURCES = ["declared", "estimated"] as const;
export type FreeIntakeSource = (typeof FREE_INTAKE_SOURCES)[number];

/**
 * Something eaten that is not a food or a recipe of the app: free energy (a treat, a meal out) with the macros the person knows.
 * `kcal` is always known (it is what the entry IS); a macro the person does not know is `null`, never 0.
 */
export type FreeIntake = Readonly<{
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  source: FreeIntakeSource;
  /** What it was, in the person's words (optional). */
  label?: string;
}>;

export type FreeIntakeInput = Readonly<{
  kcal: number;
  protein?: number | null;
  carbs?: number | null;
  fat?: number | null;
  source: FreeIntakeSource;
  label?: string;
}>;

/** Nobody eats this in one sitting: a bound that stops a typo from becoming a day. */
export const FREE_KCAL_MAX = 20_000;
export const FREE_MACRO_MAX = 2_000;

function macroOf(value: number | null | undefined): number | null | "invalid" {
  if (value === undefined || value === null) return null;
  return finite(value) && value >= 0 && value <= FREE_MACRO_MAX ? value : "invalid";
}

/** Checks free energy: kcal above 0, macros known or `null`; returns it frozen. */
export function createFreeIntake(input: FreeIntakeInput): Result<FreeIntake, FreeIntakeError> {
  if (!finite(input.kcal) || !(input.kcal > 0) || input.kcal > FREE_KCAL_MAX) return err("invalid-free-intake");
  if (!(FREE_INTAKE_SOURCES as readonly string[]).includes(input.source)) return err("invalid-free-intake");
  const protein = macroOf(input.protein);
  const carbs = macroOf(input.carbs);
  const fat = macroOf(input.fat);
  if (protein === "invalid" || carbs === "invalid" || fat === "invalid") return err("invalid-free-intake");
  const label = input.label?.trim() ?? "";
  return ok(Object.freeze({ kcal: input.kcal, protein, carbs, fat, source: input.source, ...(label === "" ? {} : { label }) }));
}

/** The nutrients of a free entry as a part of a total: what the person did not give is unknown, not zero. */
export function freeNutrients(free: FreeIntake): NutrientAmounts {
  return Object.freeze({ kcal: free.kcal, protein: free.protein, carbs: free.carbs, fat: free.fat, fibre: null, sugars: null, saturated: null, salt: null });
}

