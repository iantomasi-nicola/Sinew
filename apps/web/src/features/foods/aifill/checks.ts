import type { AiFoodFillAnswer, FoodFillField, NutrientKey } from "@sinew/domain";
import { NUTRIENT_KEYS } from "@sinew/domain";

/*
  Checks on the numbers of an AI estimate, in code and not by asking the model again. They never fix a value: a value
  that fails is shown with a warning and is not selected, so the person decides. Two models are compared: when they
  disagree the value is flagged, when they agree the middle value is used and it is said.
*/

export type Per100 = Readonly<Partial<Record<NutrientKey, number>>>;

/** Energy from the macronutrients, the Atwater general factors: 4 kcal/g protein and carbohydrate, 9 kcal/g fat, 2 kcal/g fibre (carbohydrate here excludes fibre). */
export const ATWATER = { protein: 4, carbs: 4, fat: 9, fibre: 2 } as const;
/** Energy may differ from the Atwater sum by 15 % or 20 kcal, whichever is more (rounding, alcohol, polyols, real variation). */
export const ATWATER_RELATIVE = 0.15;
export const ATWATER_ABSOLUTE_KCAL = 20;
/** A part may exceed its whole by this much before it is flagged (rounding on labels). */
const PART_TOLERANCE_G = 0.5;
/** No food holds more than 30 g of salt per 100 g except salt itself and some seasonings: above it a value is not believed without a look. */
export const SALT_PLAUSIBLE_MAX_G = 30;

export type IssueCode = "atwater" | "sugars-over-carbs" | "saturated-over-fat" | "salt-high";
export interface Issue {
  readonly code: IssueCode;
  /** The proposed fields the warning belongs to. */
  readonly fields: readonly NutrientKey[];
}

/** The Atwater energy of the values, or `null` when protein, carbohydrate or fat is unknown (fibre unknown counts as none). */
export function atwaterKcal(v: Per100): number | null {
  if (v.protein === undefined || v.carbs === undefined || v.fat === undefined) return null;
  return ATWATER.protein * v.protein + ATWATER.carbs * v.carbs + ATWATER.fat * v.fat + ATWATER.fibre * (v.fibre ?? 0);
}

/** What does not add up in a set of values per 100 g (the macros together above 100 g are already refused by the domain). */
export function coherenceIssues(v: Per100): readonly Issue[] {
  const issues: Issue[] = [];
  const atwater = atwaterKcal(v);
  if (v.kcal !== undefined && atwater !== null) {
    const gap = Math.abs(v.kcal - atwater);
    if (gap > ATWATER_ABSOLUTE_KCAL && gap > ATWATER_RELATIVE * atwater) issues.push({ code: "atwater", fields: ["kcal", "protein", "carbs", "fat", "fibre"] });
  }
  if (v.sugars !== undefined && v.carbs !== undefined && v.sugars > v.carbs + PART_TOLERANCE_G) issues.push({ code: "sugars-over-carbs", fields: ["sugars", "carbs"] });
  if (v.saturated !== undefined && v.fat !== undefined && v.saturated > v.fat + PART_TOLERANCE_G) issues.push({ code: "saturated-over-fat", fields: ["saturated", "fat"] });
  if (v.salt !== undefined && v.salt > SALT_PLAUSIBLE_MAX_G) issues.push({ code: "salt-high", fields: ["salt"] });
  return issues;
}

// ---------------------------------------------------------------- two models

/** Two values of the same nutrient disagree when they differ by more than 15 % of the larger AND by more than this much (kcal, or grams). */
export const DISCORD_RELATIVE = 0.15;
const DISCORD_ABSOLUTE: Readonly<Record<NutrientKey, number>> = { kcal: 10, protein: 1, carbs: 1, fat: 1, fibre: 1, sugars: 1, saturated: 1, salt: 0.5 };

export interface Discord {
  readonly a: number;
  readonly b: number;
}

export interface MergedEstimate {
  readonly answer: AiFoodFillAnswer;
  /** The nutrients on which two models disagree, with both values. */
  readonly discordant: ReadonlyMap<FoodFillField, Discord>;
  /** How many answers were put together. */
  readonly models: number;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const LEVEL = { low: 0, medium: 1, high: 2 } as const;

/**
 * One answer from one or two: with two, every nutrient both gave becomes their middle value (the median of two is the
 * mean) and, if they differ by more than 15 % and more than a small absolute amount, it is flagged as discordant and the
 * confidence is lowered to «low». The last answer is the main one for everything that is not a nutrient (sizes, aisle,
 * corrections). With one answer nothing is compared.
 */
export function mergeEstimates(answers: readonly AiFoodFillAnswer[]): MergedEstimate | null {
  const main = answers.at(-1);
  if (main === undefined) return null;
  const other = answers.length > 1 ? answers[0] : undefined;
  if (other === undefined) return { answer: main, discordant: new Map(), models: 1 };
  const fill: Record<string, unknown> = { ...main.fill };
  const discordant = new Map<FoodFillField, Discord>();
  for (const key of NUTRIENT_KEYS) {
    const a = other.fill[key];
    const b = main.fill[key];
    if (typeof a !== "number") continue;
    if (typeof b !== "number") {
      fill[key] = a;
      continue;
    }
    fill[key] = round3((a + b) / 2);
    if (Math.abs(a - b) > Math.max(DISCORD_ABSOLUTE[key], DISCORD_RELATIVE * Math.max(a, b))) discordant.set(key, { a, b });
  }
  for (const key of ["pieceAmount", "packAmount", "aisle"] as const) if (fill[key] === undefined || fill[key] === null) fill[key] = other.fill[key];
  const levels = answers.flatMap((x) => (x.confidence === null || x.confidence === undefined ? [] : [LEVEL[x.confidence]]));
  const lowest = levels.length === 0 ? null : (["low", "medium", "high"] as const)[Math.min(...levels)] ?? null;
  const confidence = discordant.size > 0 ? "low" : lowest;
  return { answer: { ...main, fill: fill as AiFoodFillAnswer["fill"], confidence }, discordant, models: answers.length };
}
