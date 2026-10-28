import { ActionBar, Button, Field } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import { saveTargets } from "./actions";
import type { Controls } from "./controls";
import { MIN_COVERAGE, TOLERANCE } from "./mealplan";
import styles from "./MealPlan.module.css";
import { CloseLink } from "./CloseLink";
import { checkTargets, TARGET_KEYS, TARGET_LIMIT, type TargetKey, type TargetsRead } from "./targets";

type Texts = Record<TargetKey, { min: string; max: string }>;

/** A number typed with a comma or a point; empty is «no limit», anything else that is not a number is refused as a whole. */
function parse(text: string): number | undefined | "bad" {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return "bad";
  return Number(trimmed.replace(",", "."));
}

/** The person's own minimum and maximum for energy and the three macros. Nothing is suggested: the numbers are theirs. */
export function TargetsSheet({ controls, read }: { readonly controls: Controls; readonly read: TargetsRead }) {
  const { format, targets } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  const [texts, setTexts] = useState<Texts>(() =>
    Object.fromEntries(TARGET_KEYS.map((key) => [key, { min: targets[key]?.min === undefined ? "" : String(targets[key]?.min), max: targets[key]?.max === undefined ? "" : String(targets[key]?.max) }])) as Texts,
  );
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    const candidate: Record<string, { min?: number; max?: number }> = {};
    for (const key of TARGET_KEYS) {
      const min = parse(texts[key].min);
      const max = parse(texts[key].max);
      if (min === "bad" || max === "bad") return setError(fill(t("tg.invalid"), { limit: fmt.number(TARGET_LIMIT) }));
      candidate[key] = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
    }
    const checked = checkTargets(candidate);
    if (!checked.ok) return setError(fill(t("tg.invalid"), { limit: fmt.number(TARGET_LIMIT) }));
    const written = await saveTargets(controls.ctx, checked.targets);
    if (!written.ok) return setError(fill(t("mp.failed"), { reason: written.error }));
    controls.say(t("tg.saved"));
    void navigate(controls.closeHref);
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("tg.title")}>
      <h2 className={styles["formTitle"]}>{t("tg.title")}</h2>
      <p className={styles["muted"]}>{t("tg.hint")}</p>
      {read.status === "invalid" && <p className={styles["error"]}>{fill(t("tg.unreadable"), { reason: read.reason })}</p>}
      {TARGET_KEYS.map((key) => (
        <div key={key} className={styles["pair"]}>
          <Field label={`${t(`tg.${key}`)} · ${t("tg.min")}`} inputMode="decimal" autoComplete="off" value={texts[key].min} onChange={(event) => setTexts({ ...texts, [key]: { ...texts[key], min: event.target.value } })} />
          <Field label={`${t(`tg.${key}`)} · ${t("tg.max")}`} inputMode="decimal" autoComplete="off" value={texts[key].max} onChange={(event) => setTexts({ ...texts, [key]: { ...texts[key], max: event.target.value } })} />
        </div>
      ))}
      <p className={styles["muted"]}>{fill(t("tg.method"), { tolerance: fmt.number(TOLERANCE * 100), coverage: fmt.number(MIN_COVERAGE * 100) })}</p>
      <ActionBar tertiary={<CloseLink controls={controls} />} primary={<Button onClick={() => void save()}>{t("tg.save")}</Button>} />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
