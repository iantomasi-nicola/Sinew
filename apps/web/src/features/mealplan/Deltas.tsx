import type { NutritionTargetKey } from "@sinew/data";
import type { TargetDelta } from "@sinew/domain";
import { VisuallyHidden } from "@sinew/ui";
import { Icon, type IconName } from "../../icons/Icon";
import type { MealFormat } from "./format";
import { deltaList, sameGap, verdictOf, type DayModel, type ShownStatus } from "./mealplan";
import styles from "./MealPlan.module.css";

const MARKS: Readonly<Record<ShownStatus, IconName>> = { over: "up", under: "down", ok: "check", unknown: "unknown", pending: "pending" };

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
  /** Only the limits, under a plain caption: the verdict was already said by the block above. */
  readonly bare?: boolean;
  /** What the gap is of: a day (default) or a whole week, whose pending verdict says «Settimana in corso». */
  readonly period?: "day" | "week";
}

/**
 * How far a day is from the person's limits, in three ways at once so that colour is never the only one: a MARK (an icon: up, down, check, question, clock) with the
 * colour of the state, the WORD («Sopra i limiti») and the NUMBER with its sign («+230 kcal»). The one-line verdict leads; the list under
 * it gives each limit. A nutrient with too little data says «dato mancante», with how much is known, and is never «ok».
 */
export function Deltas({ deltas, coverage = {}, format, compact = false, open = false, caption, label, bare = false, period = "day" }: DeltasProps) {
  const list = deltaList(deltas, open);
  const verdict = verdictOf(deltas, open);
  if (verdict === null) return null;
  const shown = compact ? list.filter(({ delta }) => delta.status !== "ok") : list;
  return (
    <div className={styles["gap"]} data-status={verdict}>
      {bare ? (
        caption !== undefined && <p className={styles["bareCaption"]}>{caption}</p>
      ) : (
        <p className={styles["verdict"]} data-status={verdict}>
          <span aria-hidden="true" className={styles["mark"]}>
            <Icon name={MARKS[verdict]} size={16} />
          </span>
          {caption !== undefined && <span className={styles["verdictCaption"]}>{caption}</span>}
          <strong>{verdict === "pending" && period === "week" ? format.t("v.pendingWeek") : format.verdictWord(verdict)}</strong>
        </p>
      )}
      {shown.length > 0 && (
        <ul className={styles["deltas"]} aria-label={label ?? format.t("mp.gap")}>
          {shown.map(({ key, delta }) => (
            <li key={key} className={styles["delta"]} data-status={delta.status} data-key={key}>
              <span aria-hidden="true" className={styles["mark"]}>
                <Icon name={MARKS[delta.status]} size={16} />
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

/** The limits of `deltas` whose key is in `keys`. */
function only(deltas: DeltasProps["deltas"], keys: readonly NutritionTargetKey[]): DeltasProps["deltas"] {
  const out: Partial<Record<NutritionTargetKey, TargetDelta>> = {};
  for (const key of keys) {
    const delta = deltas[key];
    if (delta !== undefined) out[key] = delta;
  }
  return out;
}

/**
 * The gap of a day, once per fact: the plan's, or both when they read the same («Previsto e mangiato»). What was eaten gets a block of
 * its own only when it says something the plan does not: another verdict, or limits with other numbers. A minimum not reached on a day
 * that is not over (`open`) is not news, so it is never repeated under the plan's own «sotto».
 */
export function Gaps({ model, format, compact = false, open = false }: { readonly model: DayModel; readonly format: MealFormat; readonly compact?: boolean; readonly open?: boolean }) {
  const plan = deltaList(model.deltas);
  const eaten = deltaList(model.eatenDeltas, open);
  const { t } = format;
  if (plan.length > 0 && eaten.length > 0 && sameGap(plan, eaten)) {
    return <Deltas deltas={model.deltas} coverage={model.coverage.eaten} format={format} compact={compact} caption={t("gap.both")} label={t("gap.bothAria")} />;
  }
  const sameVerdict = verdictOf(model.deltas) === verdictOf(model.eatenDeltas, open);
  const news = eaten.filter(({ key, delta }) => {
    const planned = plan.find((p) => p.key === key)?.delta;
    if (planned === undefined || planned.amount !== delta.amount) return true;
    // The same number under «sotto» (the plan) and «da raggiungere» (the day is not over) is one fact, not two.
    const alike = (status: ShownStatus): ShownStatus => (status === "pending" ? "under" : status);
    return alike(planned.status) !== alike(delta.status);
  });
  const showEaten = eaten.length > 0 && (!sameVerdict || news.length > 0);
  return (
    <>
      {plan.length > 0 &&
        (eaten.length > 0 && !showEaten ? (
          // What was eaten reads like the plan (same numbers, a minimum «da raggiungere» where the plan says «sotto»): one block says both.
          <Deltas deltas={model.deltas} coverage={model.coverage.eaten} format={format} compact={compact} caption={t("gap.both")} label={t("gap.bothAria")} />
        ) : (
          <Deltas deltas={model.deltas} coverage={model.coverage.planned} format={format} compact={compact} {...(showEaten ? { caption: t("gap.planned") } : {})} />
        ))}
      {showEaten && (
        <Deltas
          deltas={sameVerdict ? only(model.eatenDeltas, news.map(({ key }) => key)) : model.eatenDeltas}
          coverage={model.coverage.eaten}
          format={format}
          compact={compact}
          open={open}
          caption={t("gap.eaten")}
          label={t("gap.eatenAria")}
          bare={sameVerdict}
        />
      )}
    </>
  );
}
