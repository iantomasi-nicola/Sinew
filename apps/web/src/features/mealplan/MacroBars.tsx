import type { NutritionTargetKey } from "@sinew/data";
import { buttonClassName } from "@sinew/ui";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../pantry/format";
import { anyOver, type DiaryBar } from "./diary";
import { DIARY_MESSAGES, type DiaryKey } from "./diary-messages";
import type { MealFormat } from "./format";
import styles from "./MacroBars.module.css";

const NAME: Readonly<Record<NutritionTargetKey, DiaryKey>> = { kcal: "dy.kcal", carbs: "dy.carbs", protein: "dy.protein", fat: "dy.fat" };

export interface MacroBarsProps {
  readonly bars: readonly DiaryBar[];
  readonly format: MealFormat;
  /** The day is not over: a minimum not reached yet is «mancano», never a failure. */
  readonly open: boolean;
  /** Where the limits are set, offered once when none is. */
  readonly limitsHref?: string;
  /** The short form that stays on screen once the bars have scrolled away: figures and bars only. */
  readonly compact?: boolean;
}

/**
 * Energy and the three macros of a day as bars: what was EATEN (the log) against the goal, said in numbers and in words, so the colour is never
 * the only carrier. Past a ceiling the bar turns to the error tone, shows a mark and says by how much. Each bar is a labelled meter.
 */
export function MacroBars({ bars, format, open, limitsHref, compact = false }: MacroBarsProps) {
  const t = useCatalog(DIARY_MESSAGES);
  const energy = bars.find((bar) => bar.key === "kcal");
  const macros = bars.filter((bar) => bar.key !== "kcal");
  const noGoals = bars.every((bar) => bar.state === "none");
  const num = (value: number): string => format.fmt.number(Math.round(value));

  const words = (bar: DiaryBar, short: boolean): string => {
    const unit = format.unit(bar.key);
    switch (bar.state) {
      case "none":
        return t("dy.none");
      case "empty":
        return t("dy.empty");
      case "unknown":
        return t("dy.unknown");
      case "over":
        return bar.over === null ? t("dy.overDay") : fill(t(short ? "dy.overShort" : "dy.over"), { value: num(bar.over), unit });
      case "under":
        return bar.left === null ? t("dy.reached") : fill(t(open ? "dy.toReach" : "dy.left"), { value: num(bar.left), unit });
      case "within":
        return bar.left === null || bar.goalKind === "min" ? t("dy.reached") : fill(t("dy.left"), { value: num(bar.left), unit });
    }
  };
  const figure = (bar: DiaryBar, large = false): string => {
    const unit = format.unit(bar.key);
    const eaten = bar.state === "empty" ? "–" : format.figure(bar.eaten);
    if (bar.goal === null) return fill(t("dy.eatenOnly"), { eaten, unit });
    return fill(t(large && bar.goalKind === "min" ? "dy.ofMin" : "dy.of"), { eaten, goal: num(bar.goal), unit });
  };

  /** The eaten figure large, what it is measured against small beside it. */
  const split = (text: string) => {
    const at = text.indexOf(" ");
    return (
      <>
        <span className={styles["eaten"]}>{text.slice(0, at)}</span>
        <span className={styles["against"]}>{text.slice(at)}</span>
      </>
    );
  };

  const one = (bar: DiaryBar, large: boolean) => {
    const name = t(NAME[bar.key]);
    const text = `${figure(bar, large)} · ${words(bar, !large)}`;
    return (
      <div key={bar.key} className={large ? styles["energy"] : styles["macro"]} data-state={bar.state} data-key={bar.key}>
        <div className={styles["head"]}>
          <span className={styles["name"]}>{name}</span>
          <span className={styles["figure"]}>{large && bar.eaten !== null && bar.state !== "empty" ? split(figure(bar, true)) : figure(bar, large)}</span>
        </div>
        <div
          className={styles["track"]}
          role="meter"
          aria-label={fill(t("dy.meter"), { name, text: words(bar, false) })}
          aria-valuemin={0}
          aria-valuemax={bar.goal ?? 0}
          aria-valuenow={bar.goal === null || bar.eaten === null ? 0 : Math.min(bar.eaten.amount, bar.goal)}
          aria-valuetext={text}
          style={{ "--share": bar.share } as CSSProperties}
        />
        {(large || (bar.state !== "none" && bar.state !== "empty")) && (
          <p className={styles["words"]}>
            {bar.state === "over" && <span aria-hidden="true">▲ </span>}
            {words(bar, !large)}
          </p>
        )}
      </div>
    );
  };

  return (
    <section className={styles["bars"]} aria-label={t("dy.bars")} data-over={anyOver(bars) ? "true" : "false"} data-compact={compact ? "true" : undefined}>
      {energy !== undefined && one(energy, true)}
      <div className={styles["macros"]}>{macros.map((bar) => one(bar, false))}</div>
      {!compact && noGoals && limitsHref !== undefined && (
        <Link className={buttonClassName("tonal")} to={limitsHref}>
          {t("dy.setLimits")}
        </Link>
      )}
    </section>
  );
}
