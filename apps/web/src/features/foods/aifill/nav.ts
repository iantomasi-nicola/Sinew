import { z } from "zod";
import { CaptureEntrySchema } from "../capture/nav";

/*
  What the two screens of «Fill in with AI» hand each other through the address (router state, which the browser keeps
  across a reload). Always read through a schema: state from an older version, or hand-made, never breaks a screen.
*/

export const AI_FILL_PATH = "/foods/ai-fill";
export const AI_FILL_REVIEW_PATH = "/foods/ai-fill/review";

/** What the person asked the AI for: the empty fields, a check of the values that look wrong, the price. */
export const AskedSchema = z.object({ fill: z.boolean(), correct: z.boolean(), price: z.boolean() });
export type Asked = z.infer<typeof AskedSchema>;

/** What the ask screen hands the review: the editor it came from, the text the AI answered, and what was asked. */
export const FillReviewStateSchema = z.object({
  entry: CaptureEntrySchema,
  asked: AskedSchema,
  answer: z.object({ text: z.string().max(100_000), model: z.string().min(1).max(80) }),
  /** The day the AI answered (YYYY-MM-DD). */
  at: z.string(),
});
export type FillReviewState = z.infer<typeof FillReviewStateSchema>;
