import { parseAiPhotoFood } from "@sinew/data";
import { createAiOrigin, err, foodFromPhotoSummary, isIsoDate, ok, proposeFoodFromPhotos, type FoodInput, type PhotoFoodOutcome, type PhotoFoodSummary, type PhotoReading, type Result } from "@sinew/domain";
import { draftFromForm } from "./draft";
import type { ReviewState } from "./nav";

/*
  From what the AI answered to what the person reviews. Pure: the answers are read as data by the tolerant reader, turned
  into proposals by the domain (the code decoded on the device wins over the one the model read), and nothing is written.
*/

export type ReviewFailure = "unreadable" | "impossible";

export interface Review {
  /** The food as the form is now: what the accepted proposals are applied to. */
  readonly draft: FoodInput;
  readonly outcome: PhotoFoodOutcome;
  readonly summary: PhotoFoodSummary;
  readonly model: string;
  /** Fields the reader could not use. */
  readonly dropped: readonly string[];
}

export function buildReview(state: ReviewState): Result<Review, ReviewFailure> {
  const readings: PhotoReading[] = [];
  const dropped = new Set<string>();
  for (const answer of state.answers) {
    const parsed = parseAiPhotoFood(answer.text);
    if (!parsed.ok) continue;
    readings.push(parsed.value.answer);
    for (const name of parsed.value.dropped) dropped.add(name);
  }
  const model = state.answers[0]?.model ?? "";
  if (readings.length === 0 || !isIsoDate(state.at)) return err("unreadable");
  const origin = createAiOrigin(model, state.at);
  if (!origin.ok) return err("unreadable");
  const draft = draftFromForm(state.entry.form, state.entry.id);
  const outcome = proposeFoodFromPhotos(draft, readings, {
    origin: origin.value,
    ...(state.scan === null ? {} : { scannedBarcode: state.scan.text, scanFormat: state.scan.format }),
  });
  if (!outcome.ok) return err("impossible");
  return ok({ draft, outcome: outcome.value, summary: foodFromPhotoSummary(outcome.value), model, dropped: [...dropped] });
}
