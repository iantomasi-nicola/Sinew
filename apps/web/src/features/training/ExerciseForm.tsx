import { CUSTOM_EXERCISE_MAX_NAME, CUSTOM_EXERCISE_MAX_NOTE, EXERCISE_EQUIPMENT, SORENESS_GROUPS, type CustomExercise, type ExerciseEquipment, type SorenessGroup } from "@sinew/domain";
import { Button, Chip, ConfirmAction, Field } from "@sinew/ui";
import { useState } from "react";
import { fill } from "../pantry/format";
import type { TrainingFormat } from "./format";
import styles from "./Exercises.module.css";
import shared from "./Training.module.css";
import type { TrainingKey } from "./messages";

export type ExerciseFormProps = Readonly<{
  format: TrainingFormat;
  /** The exercise being edited; `null` for a new one. */
  editing: CustomExercise | null;
  /** Resolves to an error code, or `null` when saved. */
  onSave: (value: { name: string; equipment: ExerciseEquipment | undefined; muscles: readonly SorenessGroup[]; note: string }) => Promise<string | null>;
  onDelete: () => void;
  onCancel: () => void;
}>;

/** The form of a custom exercise: a name, the equipment and the muscles (everything but the name is optional: unknown is not a default). */
export function ExerciseForm({ format, editing, onSave, onDelete, onCancel }: ExerciseFormProps) {
  const { t, tf } = format;
  const [name, setName] = useState(editing?.name ?? "");
  const [equipment, setEquipment] = useState<ExerciseEquipment | undefined>(editing?.equipment);
  const [muscles, setMuscles] = useState<readonly SorenessGroup[]>(editing?.muscles ?? []);
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await onSave({ name, equipment, muscles, note });
    setBusy(false);
    setError(result);
  };
  const key = (code: string): TrainingKey | null => (["invalid-name", "taken", "invalid-note"].includes(code) ? (`ex.err.${code}` as TrainingKey) : null);
  const failed = error === null ? undefined : key(error) !== null ? t(key(error) as TrainingKey) : tf("ex.form.failed", { reason: error });
  const nameError = error === "invalid-name" || error === "taken" ? failed : undefined;

  return (
    <form
      className={styles["form"]}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Field label={t("ex.form.name")} hint={t("ex.form.nameHint")} value={name} maxLength={CUSTOM_EXERCISE_MAX_NAME} onChange={(e) => setName(e.target.value)} {...(nameError === undefined ? {} : { error: nameError })} />
      <fieldset className={styles["group"]}>
        <legend className={styles["legend"]}>{t("ex.form.equipment")}</legend>
        <div className={styles["chips"]}>
          {EXERCISE_EQUIPMENT.map((e) => (
            <Chip key={e} selected={equipment === e} onToggle={(on) => setEquipment(on ? e : undefined)}>
              {t(`ex.eq.${e}`)}
            </Chip>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles["group"]}>
        <legend className={styles["legend"]}>{t("ex.form.muscles")}</legend>
        <div className={styles["chips"]}>
          {SORENESS_GROUPS.map((g) => (
            <Chip key={g} selected={muscles.includes(g)} onToggle={(on) => setMuscles(on ? [...muscles, g] : muscles.filter((m) => m !== g))}>
              {t(`ex.mu.${g}`)}
            </Chip>
          ))}
        </div>
      </fieldset>
      <Field label={t("ex.form.note")} value={note} maxLength={CUSTOM_EXERCISE_MAX_NOTE} onChange={(e) => setNote(e.target.value)} {...(error === "invalid-note" ? { error: failed as string } : {})} />
      {failed !== undefined && nameError === undefined && error !== "invalid-note" && (
        <p className={shared["error"]} role="alert">
          {failed}
        </p>
      )}
      <div className={styles["actions"]}>
        <Button type="submit" disabled={busy}>
          {t("ex.form.save")}
        </Button>
        <Button variant="text" onClick={onCancel}>
          {t("ex.form.cancel")}
        </Button>
        {editing !== null && <ConfirmAction label={t("ex.form.delete")} prompt={fill(t("ex.form.deletePrompt"), { name: editing.name })} confirmLabel={t("ex.form.confirm")} cancelLabel={t("ex.form.cancel")} onConfirm={onDelete} />}
      </div>
    </form>
  );
}
