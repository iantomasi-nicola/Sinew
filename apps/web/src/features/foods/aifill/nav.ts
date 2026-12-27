import { z } from "zod";
import type { FoodForm } from "../lib/food-form";
import type { ReferenceCandidate } from "../reference/usda";

/*
  «Fill in with AI» is a sheet of the food editor, not a screen of its own: the address of the editor with this hash is the
  sheet (Back closes it). What the sheet holds while it works (the question, the answer) lives in the sheet and goes with it.
*/

export const AI_FILL_HASH = "#ai-fill";

/** What the person asked the AI for: the empty fields, a check of the values that look wrong, the price. */
export const AskedSchema = z.object({ fill: z.boolean(), correct: z.boolean(), price: z.boolean() });
export type Asked = z.infer<typeof AskedSchema>;

/** The record of the reference database the person's food was matched to, and how (the numbers come from the record). */
export interface ReferenceMatch {
  readonly candidate: ReferenceCandidate;
  /** Why the AI chose it, one line (the AI chose the record; it wrote no number). */
  readonly reason: string | null;
  readonly queries: readonly string[];
  /** The model that wrote the search texts and chose the record; `null` when the person searched and chose it by hand. */
  readonly model: string | null;
  /** For a food measured in ml: the density (g/ml) of the record itself that turned its values per 100 g into values per 100 ml. */
  readonly density?: number;
}

/** One answer of a model: the text it gave and the model as the provider names it. */
export interface ModelAnswer {
  readonly text: string;
  readonly model: string;
}

interface ReviewBase {
  /** The id of the food being edited, `null` for a new one. */
  readonly id: string | null;
  readonly form: FoodForm;
  readonly asked: Asked;
  /** The day of the answer (YYYY-MM-DD). */
  readonly at: string;
}

/**
 * What the review is built from: the food as the form is now, what was asked, the day, and where the values come from.
 * `gemini`: the answers of one or two models. `reference`: the record of the reference database.
 */
export type FillReviewState = ReviewBase & ({ readonly via: "gemini"; readonly answers: readonly ModelAnswer[] } | { readonly via: "reference"; readonly match: ReferenceMatch });
