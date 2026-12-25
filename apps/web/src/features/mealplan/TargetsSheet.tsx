import { NUTRITION_TARGET_KEYS, NUTRITION_TARGET_LIMIT, nutritionTargetsFromData, type NutritionTargetKey, type NutritionTargetsLookup } from "@sinew/data";
import { ActionBar, Badge, Button, Callout, Field, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import { SupportDetail } from "../../components/SupportDetail";
import { saveTargets } from "./actions";
import type { Controls } from "./controls";
import { MIN_COVERAGE, TOLERANCE } from "./mealplan";
import styles from "./MealPlan.module.css";

type Texts = Record<NutritionTargetKey, { min: string; max: string }>;

/** A number typed with a comma or a point; empty is «no limit», anything else that is not a number is refused as a whole. */
function parse(text: string): number | undefined | "bad" {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (!/^\d+([.,]\d+)?$/.test(trimmed)) return "bad";
  return Number(trimmed.replace(",", "."));
}

/** The person's own minimum and maximum for energy and the three macros. Nothing is suggested: the numbers are theirs. */
export function TargetsSheet({ controls, read }: { readonly controls: Controls; readonly read: NutritionTargetsLookup }) {
  const { format, targets } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  const close = (): void => void navigate(controls.closeHref);
  const [texts, setTexts] = useState<Texts>(() =>
    Object.fromEntries(NUTRITION_TARGET_KEYS.map((key) => [key, { min: targets[key]?.min === undefined ? "" : String(targets[key]?.min), max: targets[key]?.max === undefined ? "" : String(targets[key]?.max) }])) as Texts,
  );
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    const candidate: Record<string, { min?: number; max?: number }> = {};
    for (const key of NUTRITION_TARGET_KEYS) {
      const min = parse(texts[key].min);
      const max = parse(texts[key].max);
      if (min === "bad" || max === "bad") return setError(fill(t("tg.invalid"), { limit: fmt.number(NUTRITION_TARGET_LIMIT) }));
      candidate[key] = { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
    }
    const checked = nutritionTargetsFromData(candidate);
    if (!checked.ok) return setError(fill(t("tg.invalid"), { limit: fmt.number(NUTRITION_TARGET_LIMIT) }));
    // The kcal limit stays «derived» only while the person leaves its numbers as they were; typing a new one makes it theirs.
    const before = controls.targets.kcal;
    const after = checked.value.limits.kcal;
    const unchanged = before?.min === after?.min && before?.max === after?.max;
    const kcalSource = after === undefined ? null : unchanged && read.status === "ok" && read.kcalSource === "derived" ? "derived" : "declared";
    const written = await saveTargets(controls.ctx, { limits: checked.value.limits, kcalSource });
    if (!written.ok) return setError(fill(t("mp.failed"), { reason: written.error }));
    controls.say(t("tg.saved"));
    close();
  };

  return (
    <Sheet
      title={t("tg.title")}
      subtitle={t("tg.hint")}
      {...(read.status === "ok" && read.kcalSource === "derived" ? { meta: <Badge description={t("tg.derived")}>{t("tg.derivedBadge")}</Badge> } : {})}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={<ActionBar label={t("tg.title")} primary={<Button onClick={() => void save()}>{t("tg.save")}</Button>} />}
    >
      {read.status === "invalid" && (
        <Callout>
          <span role="alert">{t("tg.unreadable")}</span>
          <SupportDetail detail={read.reason} />
        </Callout>
      )}
      {/* One header for the two columns; each row is a region named by its nutrient, its fields named «Minimum» and «Maximum» for assistive technology. */}
      <div className={styles["limits"]}>
        <div className={styles["limitsHead"]} aria-hidden="true">
          <span />
          <span>{t("tg.min")}</span>
          <span>{t("tg.max")}</span>
        </div>
        {NUTRITION_TARGET_KEYS.map((key) => (
          <section key={key} className={styles["limitRow"]} aria-labelledby={`limit-${key}`}>
            <h2 id={`limit-${key}`} className={styles["limitName"]}>
              {t(`tg.${key}`)}
            </h2>
            <Field hideLabel label={t("tg.min")} inputMode="decimal" autoComplete="off" value={texts[key].min} onChange={(event) => setTexts({ ...texts, [key]: { ...texts[key], min: event.target.value } })} />
            <Field hideLabel label={t("tg.max")} inputMode="decimal" autoComplete="off" value={texts[key].max} onChange={(event) => setTexts({ ...texts, [key]: { ...texts[key], max: event.target.value } })} />
          </section>
        ))}
      </div>
      <p className={styles["muted"]}>{fill(t("tg.method"), { tolerance: fmt.number(TOLERANCE * 100), coverage: fmt.number(MIN_COVERAGE * 100) })}</p>
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
