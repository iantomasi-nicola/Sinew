import { customExerciseToData, putRecord, removeRecord, type DataContext } from "@sinew/data";
import { createCustomExercise, customNameTaken, err, ok, type CustomExercise, type CustomExerciseInput, type Result } from "@sinew/domain";

/** The collection of the exercises the person added by hand (SNW-062). */
export const CUSTOM_EXERCISES = "custom_exercises";

const reason = (error: { readonly code: string; readonly reason?: string }): string => (error.code === "invalid-record" && error.reason !== undefined ? error.reason : error.code);

/** Create or replace one. `others` are the rest of the custom exercises: a second one with the same name (same identity) is refused as «taken». */
export async function saveCustomExercise(ctx: DataContext, input: CustomExerciseInput, others: readonly CustomExercise[]): Promise<Result<CustomExercise, string>> {
  const made = createCustomExercise(input);
  if (!made.ok) return err(made.error);
  if (customNameTaken(others, made.value.name, made.value.id)) return err("taken");
  const written = await putRecord(ctx, { collection: CUSTOM_EXERCISES, id: made.value.id }, customExerciseToData(made.value));
  return written.ok ? ok(made.value) : err(reason(written.error));
}

export async function deleteCustomExercise(ctx: DataContext, id: string): Promise<Result<true, string>> {
  const gone = await removeRecord(ctx, { collection: CUSTOM_EXERCISES, id });
  return gone.ok ? ok(true) : err(reason(gone.error));
}
