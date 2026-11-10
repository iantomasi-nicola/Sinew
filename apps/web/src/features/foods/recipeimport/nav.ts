import { z } from "zod";

/*
  What the import screens hand each other through the address (router state, which the browser keeps across a reload). It is
  read through a schema every time: state from an older version, or hand-made, never breaks a screen.
*/

export const IMPORT_PATH = "/recipes/import";
export const IMPORT_REVIEW_PATH = "/recipes/import/review";

export const SOURCE_KINDS = ["text", "photo", "link"] as const;
export const SourceKindSchema = z.enum(SOURCE_KINDS);

/** What the import screen hands the review: where the recipe came from, the answer of the model and how long it took. */
export const ImportReviewStateSchema = z.object({
  source: SourceKindSchema,
  /** The site a link came from (shown, never followed again). */
  host: z.string().max(253).nullable(),
  answer: z.object({ text: z.string().max(100_000), model: z.string().min(1).max(80) }),
  /** The day the recipe was read (YYYY-MM-DD). */
  at: z.string(),
  ms: z.number().int().min(0).max(600_000),
});
export type ImportReviewState = z.infer<typeof ImportReviewStateSchema>;
