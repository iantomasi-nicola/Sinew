import { exerciseKey } from "./exercises";
import { err, ok, type Result } from "./result";
import { isSorenessGroup, SORENESS_GROUPS, type SorenessGroup } from "./soreness";

/**
 * A custom exercise (SNW-062): an exercise the person names in the library without having done it yet, independent of any workout.
 * It carries only what the person says: a name, the equipment and the muscles worked (the same nine groups as the soreness report, so
 * there is one vocabulary). Nothing is estimated from it. Once a set with the same name is recorded the two are one exercise
 * (identity = `exerciseKey`), so a custom exercise never duplicates the history.
 */
export type CustomExerciseError = "invalid-id" | "invalid-name" | "invalid-equipment" | "invalid-muscles" | "invalid-note";

export const EXERCISE_EQUIPMENT = ["bodyweight", "bar", "rings", "bands", "barbell", "dumbbell", "kettlebell", "machine", "cable", "other"] as const;
export type ExerciseEquipment = (typeof EXERCISE_EQUIPMENT)[number];
export const isExerciseEquipment = (value: unknown): value is ExerciseEquipment => (EXERCISE_EQUIPMENT as readonly unknown[]).includes(value);

export const CUSTOM_EXERCISE_MAX_NAME = 60;
export const CUSTOM_EXERCISE_MAX_NOTE = 500;
export const CUSTOM_EXERCISE_MAX_MUSCLES = SORENESS_GROUPS.length;

export type CustomExercise = Readonly<{
  id: string;
  /** As written by the person (trimmed, single spaces). */
  name: string;
  equipment?: ExerciseEquipment;
  /** Distinct, in the order of `SORENESS_GROUPS`. */
  muscles: readonly SorenessGroup[];
  note?: string;
}>;

export type CustomExerciseInput = Readonly<{ id: string; name: string; equipment?: string; muscles?: readonly string[]; note?: string }>;

export function createCustomExercise(input: CustomExerciseInput): Result<CustomExercise, CustomExerciseError> {
  if (typeof input.id !== "string" || input.id.trim() === "") return err("invalid-id");
  if (typeof input.name !== "string") return err("invalid-name");
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length === 0 || name.length > CUSTOM_EXERCISE_MAX_NAME || exerciseKey(name) === "") return err("invalid-name");
  if (input.equipment !== undefined && !isExerciseEquipment(input.equipment)) return err("invalid-equipment");
  const raw = input.muscles ?? [];
  if (!Array.isArray(raw) || raw.length > CUSTOM_EXERCISE_MAX_MUSCLES) return err("invalid-muscles");
  const chosen = new Set<SorenessGroup>();
  for (const m of raw) {
    if (!isSorenessGroup(m)) return err("invalid-muscles");
    chosen.add(m);
  }
  const note = input.note === undefined ? undefined : input.note.trim();
  if (note !== undefined && note.length > CUSTOM_EXERCISE_MAX_NOTE) return err("invalid-note");
  return ok(
    Object.freeze({
      id: input.id,
      name,
      ...(input.equipment === undefined ? {} : { equipment: input.equipment }),
      muscles: Object.freeze(SORENESS_GROUPS.filter((g) => chosen.has(g))),
      ...(note === undefined || note === "" ? {} : { note }),
    }),
  );
}

/** The custom exercises sorted by name (accents and case ignored), then id. */
export function sortCustomExercises(items: readonly CustomExercise[]): readonly CustomExercise[] {
  return [...items].sort((a, b) => exerciseKey(a.name).localeCompare(exerciseKey(b.name)) || a.id.localeCompare(b.id));
}

/** Whether another custom exercise already has this name (the same exercise written differently counts). `exceptId` is the one being edited. */
export function customNameTaken(items: readonly CustomExercise[], name: string, exceptId?: string): boolean {
  const key = exerciseKey(name);
  return key !== "" && items.some((e) => e.id !== exceptId && exerciseKey(e.name) === key);
}
