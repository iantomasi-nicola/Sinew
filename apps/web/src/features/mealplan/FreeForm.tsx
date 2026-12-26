import type { FreeIntake, FreeIntakeInput } from "@sinew/domain";
import { Chip, Disclosure, Field, Section, SegmentedControl } from "@sinew/ui";
import { useState } from "react";
import type { MealFormat } from "./format";
import type { MealPlanKey } from "./messages";
import styles from "./MealPlan.module.css";

type Source = "estimated" | "declared";

/** The usual sizes of a treat (kcal): one tap fills the field, which stays editable. */
const PRESETS = [500, 800, 1000, 1200, 1500] as const;

/** A number typed with a comma or a point; empty is «unknown» (`null`), anything else that is not a number is `"bad"`. */
function parse(text: string): number | null | "bad" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return "bad";
  return Number(trimmed.replace(",", "."));
}

export interface FreeForm {
  readonly kcal: string;
  readonly setKcal: (value: string) => void;
  readonly label: string;
  readonly setLabel: (value: string) => void;
  readonly source: Source;
  readonly setSource: (value: Source) => void;
  readonly protein: string;
  readonly setProtein: (value: string) => void;
  readonly carbs: string;
  readonly setCarbs: (value: string) => void;
  readonly fat: string;
  readonly setFat: (value: string) => void;
  /** Something was typed in the kcal field. */
  readonly ready: boolean;
  /** The free energy typed, or `null` when it is not valid (kcal above zero, macros numbers or empty = unknown). */
  readonly read: () => FreeIntakeInput | null;
}

/**
 * The state of a free-energy entry (a treat, a meal out): kcal, what it was, where the numbers come from and the macros the person
 * knows. Shared by «I ate something else» (the log), «Plan a treat» and the edit of a planned treat (the plan), so they never read a number
 * differently. With `initial` the form starts from an existing entry.
 */
export function useFreeForm(initial?: FreeIntake): FreeForm {
  const text = (value: number | null | undefined): string => (value === null || value === undefined ? "" : String(value));
  const [kcal, setKcal] = useState(text(initial?.kcal));
  const [label, setLabel] = useState(initial?.label ?? "");
  const [source, setSource] = useState<Source>(initial?.source ?? "estimated");
  const [protein, setProtein] = useState(text(initial?.protein));
  const [carbs, setCarbs] = useState(text(initial?.carbs));
  const [fat, setFat] = useState(text(initial?.fat));
  const read = (): FreeIntakeInput | null => {
    const k = parse(kcal);
    const p = parse(protein);
    const c = parse(carbs);
    const f = parse(fat);
    if (k === null || k === "bad" || k <= 0 || p === "bad" || c === "bad" || f === "bad") return null;
    return { kcal: k, protein: p, carbs: c, fat: f, source, ...(label.trim() === "" ? {} : { label }) };
  };
  return { kcal, setKcal, label, setLabel, source, setSource, protein, setProtein, carbs, setCarbs, fat, setFat, ready: kcal.trim() !== "", read };
}

/** The fields of a free-energy entry. Macros are tucked away: leaving them empty is the usual case. */
export function FreeFields({ form, format, presets = false }: { readonly form: FreeForm; readonly format: MealFormat<MealPlanKey>; readonly presets?: boolean }) {
  const { t, fmt } = format;
  return (
    <>
      <Field label={t("other.kcal")} inputMode="decimal" autoComplete="off" value={form.kcal} onChange={(event) => form.setKcal(event.target.value)} />
      {presets && (
        <div className={styles["choices"]} role="group" aria-label={t("treat.presets")}>
          {PRESETS.map((value) => (
            <Chip key={value} selected={form.kcal.trim() === String(value)} onToggle={() => form.setKcal(String(value))}>
              {fmt.number(value)}
            </Chip>
          ))}
        </div>
      )}
      <Field label={t("other.label")} autoComplete="off" value={form.label} onChange={(event) => form.setLabel(event.target.value)} />
      <Section title={t("other.source")}>
        <SegmentedControl
          layout="fill"
          label={t("other.source")}
          value={form.source}
          options={[
            { value: "estimated", label: t("other.estimated") },
            { value: "declared", label: t("other.declared") },
          ]}
          onChange={form.setSource}
        />
      </Section>
      <Disclosure title={t("other.macros")}>
        <div className={styles["stack"]}>
          <p className={styles["muted"]}>{t("other.macrosHint")}</p>
          <Field label={t("n.protein")} inputMode="decimal" autoComplete="off" value={form.protein} onChange={(event) => form.setProtein(event.target.value)} />
          <Field label={t("n.carbs")} inputMode="decimal" autoComplete="off" value={form.carbs} onChange={(event) => form.setCarbs(event.target.value)} />
          <Field label={t("n.fat")} inputMode="decimal" autoComplete="off" value={form.fat} onChange={(event) => form.setFat(event.target.value)} />
        </div>
      </Disclosure>
    </>
  );
}
