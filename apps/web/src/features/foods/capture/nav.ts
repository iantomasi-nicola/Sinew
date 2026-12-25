import { z } from "zod";
import { emptyForm, FoodFormSchema } from "../lib/food-form";
import { PhotoKindSchema, ScanHitSchema, type PhotoKind } from "./photo";

/*
  What the capture screens hand each other through the address (router state, which the browser keeps across a reload).
  It is read through a schema every time: state from an older version, or hand-made, never breaks a screen.
*/

export const PHOTO_PATH = "/foods/photo";
export const REVIEW_PATH = "/foods/photo/review";
export const NEW_FOOD_PATH = "/foods/new";
export const FOODS_PATH = "/foods";

/** Only the editor of a food can be a place to come back to. */
const FROM = /^\/foods(?:\/[A-Za-z0-9-]+)?(?:\?[^#\s]*)?$/;

/** The editor a capture started from, and the form as it was. */
export const CaptureEntrySchema = z.object({
  from: z.string().regex(FROM).max(300),
  /** The id of the food being edited, `null` for a new one. */
  id: z.string().nullable(),
  form: FoodFormSchema,
});
export type CaptureEntry = z.infer<typeof CaptureEntrySchema>;

const EntryStateSchema = z.object({ entry: CaptureEntrySchema });

/** Whether the capture was started from a form (there is one to go back to). */
export const hasEntry = (state: unknown): boolean => EntryStateSchema.safeParse(state).success;

/** The entry in router state, or a new empty food when the screen was opened by its address alone. */
export function readEntry(state: unknown): CaptureEntry {
  const parsed = EntryStateSchema.safeParse(state);
  return parsed.success ? parsed.data.entry : { from: NEW_FOOD_PATH, id: null, form: emptyForm() };
}

/** What the scanner hands the product preview it opens: the editor the scan started from, so the preview can lead back to the scanner and on to that place. */
export function readScanned(state: unknown): CaptureEntry | null {
  const parsed = z.object({ scanned: CaptureEntrySchema }).safeParse(state);
  return parsed.success ? parsed.data.scanned : null;
}

/** What the photo screen starts on: the bar code (camera reads it by itself) unless the caller asks for the label or the front of the pack. */
export function readMode(state: unknown): PhotoKind {
  const parsed = z.object({ mode: PhotoKindSchema }).safeParse(state);
  return parsed.success ? parsed.data.mode : "barcode";
}

/** What a capture gives back to the editor: the form with the accepted values, and how many changed. */
export const AppliedSchema = z.object({
  form: FoodFormSchema,
  via: z.enum(["scan", "photo", "ai"]),
  changed: z.number().int().min(0),
  /** Accepted values that were not written because the field changed meanwhile. */
  conflicts: z.number().int().min(0),
});
export type Applied = z.infer<typeof AppliedSchema>;

export function readApplied(state: unknown): Applied | null {
  const parsed = z.object({ applied: AppliedSchema }).safeParse(state);
  return parsed.success ? parsed.data.applied : null;
}

/** What the photo screen hands the review: the editor it came from, the text the AI answered, and the code decoded on the device. */
export const ReviewStateSchema = z.object({
  entry: CaptureEntrySchema,
  answers: z.array(z.object({ text: z.string().max(100_000), model: z.string().min(1).max(80) })).min(1).max(8),
  /** The day the photos were read (YYYY-MM-DD). */
  at: z.string(),
  scan: ScanHitSchema.nullable(),
  /** How long the reading took, in milliseconds, as the person lived it. */
  ms: z.number().int().min(0).max(600_000).optional(),
});
export type ReviewState = z.infer<typeof ReviewStateSchema>;
