import type { NutritionTargetKey } from "@sinew/data";
import type { TargetDelta } from "@sinew/domain";
import { VisuallyHidden } from "@sinew/ui";
import type { MealFormat } from "./format";
import { deltaList, verdictOf, type ShownStatus } from "./mealplan";
import styles from "./MealPlan.module.css";

const MARKS: Readonly<Record<ShownStatus, string>> = { over: "▲", under: "▼", ok: "✓", unknown: "?", pending: "…" };

export interface DeltasProps {
  readonly deltas: Partial<Record<NutritionTargetKey, TargetDelta>>;
  /** The share (0..1) of each total whose data is known: said next to «dato mancante». */
  readonly coverage?: Partial<Record<NutritionTargetKey, number>>;
  readonly format: MealFormat;
  /** Only what needs attention is listed (the verdict above says the rest); for a small cell. */
  readonly compact?: boolean;
  /** The day is not over: a minimum not reached yet is «da raggiungere», not «sotto». */
  readonly open?: boolean;
  /** Names the block when a screen shows two of them (the plan and what was eaten). */
  readonly caption?: string;
  /** The accessible name of the list. */
  readonly label?: string;
}

/**
 * How far a day is from the person's limits, in three ways at once so that colour is never the only one: a MARK (▲ ▼ ✓ ? …) with the
 * colour of the state, the WORD («Sopra i limiti») and the NUMBER with its sign («+230 kcal»). The one-line verdict leads; the list under
 * it gives each limit. A nutrient with too little data says «dato mancante», with how much is known, and is never «ok».
 */
export function Deltas({ deltas, coverage = {}, format, compact = false, open = false, caption, label }: DeltasProps) {
  const list = deltaList(deltas, open);
  const verdict = verdictOf(deltas, open);
  if (verdict === null) return null;
  const shown = compact ? list.filter(({ delta }) => delta.status !== "ok") : list;
  return (
    <div className={styles["gap"]} data-status={verdict}>
      <p className={styles["verdict"]} data-status={verdict}>
        <span aria-hidden="true" className={styles["mark"]}>
          {MARKS[verdict]}
        </span>
        {caption !== undefined && <span className={styles["verdictCaption"]}>{caption}</span>}
        <strong>{format.verdictWord(verdict)}</strong>
      </p>
      {shown.length > 0 && (
        <ul className={styles["deltas"]} aria-label={label ?? format.t("mp.gap")}>
          {shown.map(({ key, delta }) => (
            <li key={key} className={styles["delta"]} data-status={delta.status} data-key={key}>
              <span aria-hidden="true" className={styles["mark"]}>
                {MARKS[delta.status]}
              </span>
              <span className={styles["deltaName"]}>{compact ? format.t(`n.short.${key}`) : format.t(`n.${key}`)}</span>
              {delta.status === "unknown" || delta.status === "ok" ? (
                <span className={styles["deltaValue"]}>{format.deltaWord(delta, coverage[key])}</span>
              ) : (
                <>
                  <span className={styles["deltaValue"]}>{format.signed(key, delta.amount ?? 0)}</span>
                  {compact ? <VisuallyHidden>{format.deltaWord(delta)}</VisuallyHidden> : <span className={styles["deltaWord"]}>{format.deltaWord(delta)}</span>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
