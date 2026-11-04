import { z } from "zod";
import type { FoodForm } from "../lib/food-form";

/*
  «Fill in with AI» is a sheet of the food editor, not a screen of its own: the address of the editor with this hash is the
  sheet (Back closes it). What the sheet holds while it works (the question, the answer) lives in the sheet and goes with it.
*/

export const AI_FILL_HASH = "#ai-fill";

/** What the person asked the AI for: the empty fields, a check of the values that look wrong, the price. */
export const AskedSchema = z.object({ fill: z.boolean(), correct: z.boolean(), price: z.boolean() });
export type Asked = z.infer<typeof AskedSchema>;

/** What the review is built from: the food as the form is now, what was asked, the text the AI answered, and the day it answered. */
export interface FillReviewState {
  /** The id of the food being edited, `null` for a new one. */
  readonly id: string | null;
  readonly form: FoodForm;
  readonly asked: Asked;
  readonly answer: { readonly text: string; readonly model: string };
  /** The day the AI answered (YYYY-MM-DD). */
  readonly at: string;
}
