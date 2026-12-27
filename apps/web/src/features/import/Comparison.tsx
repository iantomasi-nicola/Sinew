import { compareEngineToSinew, type DifferenceCause, type EngineComparison, type LegacyImportPlan, type MacroComparison, type ValueComparison } from "@sinew/data";
import { Button, List, ListItem, Section } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { numberFormat } from "../../i18n/intl";
import styles from "./Import.module.css";
import { fill, IMPORT_MESSAGES, type ImportKey } from "./messages";

/** Rows listed per block: the comparison is for spotting a difference, not for reading two years of days. */
const LISTED = 12;

const CAUSE_KEY: Readonly<Record<DifferenceCause, ImportKey>> = {
  "quarantined-entries": "compare.cause.quarantined-entries",
  "recipe-snapshot": "compare.cause.recipe-snapshot",
  "not-imported": "compare.cause.not-imported",
  unexplained: "compare.cause.unexplained",
};

type Block = "plannedDays" | "plannedWeeks" | "eatenDays" | "eatenWeeks";
const BLOCKS: readonly Block[] = ["plannedDays", "plannedWeeks", "eatenDays", "eatenWeeks"];

/** The comparison read from the file in this visit; a file that is not parseable has none. */
export function readComparison(text: string, plan: LegacyImportPlan): EngineComparison | null {
  try {
    return compareEngineToSinew(JSON.parse(text) as unknown, plan);
  } catch {
    return null;
  }
}

/**
 * Engine's numbers against the ones Sinew computes on what it created: kcal and macros by day and week, mean weight, km.
 * Every difference carries its cause. Computed on request (a two-year file takes a moment), closed until asked for.
 */
export function Comparison({ text, plan }: { readonly text: string; readonly plan: LegacyImportPlan }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const [state, setState] = useState<EngineComparison | "none" | null>(null);

  function compute(): void {
    setState(readComparison(text, plan) ?? "none");
  }

  return (
    <Section title={t("compare.title")} description={t("compare.body")}>
      {state === null ? (
        <Button variant="tonal" onClick={compute}>
          {t("compare.show")}
        </Button>
      ) : state === "none" ? (
        <p className={styles["lead"]} role="status">
          {t("compare.unavailable")}
        </p>
      ) : (
        <Result comparison={state} />
      )}
    </Section>
  );
}

function Result({ comparison }: { readonly comparison: EngineComparison }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const number = numberFormat(locale, { maximumFractionDigits: 1 });
  const unexplained = comparison.differences.unexplained;
  const causes = (Object.keys(comparison.differences) as DifferenceCause[]).filter((c) => comparison.differences[c] > 0);
  const macroRow = (kind: "day" | "week", row: MacroComparison) => (
    <ListItem
      key={`${kind}/${row.day}`}
      title={row.day}
      description={`${fill(t("compare.kcal"), { engine: number.format(row.engine.kcal), sinew: number.format(row.sinew.kcal) })}${row.cause === null ? "" : ` · ${t(CAUSE_KEY[row.cause])}`}`}
    />
  );
  const valueRow = (row: ValueComparison) => (
    <ListItem
      key={row.label}
      title={row.label === "total" ? t("compare.total") : row.label === "steps" ? t("compare.steps") : row.label}
      description={`${fill(t("compare.values"), { engine: number.format(row.engine), sinew: number.format(row.sinew) })}${row.cause === null ? "" : ` · ${t(CAUSE_KEY[row.cause])}`}`}
    />
  );
  return (
    <div className={styles["stack"]}>
      <p className={unexplained === 0 ? styles["lead"] : styles["error"]} role="status">
        {unexplained === 0 ? t("compare.noUnexplained") : fill(t("compare.unexplained"), { n: number.format(unexplained) })}
      </p>
      {causes.length > 0 && (
        <List label={t("compare.causes")}>
          {causes.map((c) => (
            <ListItem key={c} title={t(CAUSE_KEY[c])} value={number.format(comparison.differences[c])} />
          ))}
        </List>
      )}
      {BLOCKS.map((block) => {
        const rows = comparison[block];
        const differing = rows.filter((r) => r.cause !== null);
        if (rows.length === 0) return null;
        return (
          <div key={block} className={styles["stack"]}>
            <h3 className={styles["heading"]}>{t(`compare.${block}` as ImportKey)}</h3>
            <p className={styles["lead"]}>{fill(t("compare.agree"), { same: number.format(rows.length - differing.length), total: number.format(rows.length) })}</p>
            {differing.length > 0 && <List label={t(`compare.${block}` as ImportKey)}>{differing.slice(0, LISTED).map((r) => macroRow(block.endsWith("Days") ? "day" : "week", r))}</List>}
            {differing.length > LISTED && <p className={styles["lead"]}>{fill(t("compare.more"), { n: number.format(differing.length - LISTED) })}</p>}
          </div>
        );
      })}
      {comparison.weightWeeks.length > 0 && <Values title={t("compare.weightWeeks")} rows={comparison.weightWeeks} render={valueRow} />}
      <Values title={t("compare.distance")} rows={comparison.distance} render={valueRow} always />
      {comparison.steps.engine > 0 && <Values title={t("compare.steps")} rows={[comparison.steps]} render={valueRow} always />}
    </div>
  );
}

function Values({ title, rows, render, always = false }: { readonly title: string; readonly rows: readonly ValueComparison[]; readonly render: (row: ValueComparison) => React.ReactNode; readonly always?: boolean }) {
  const shown = always ? rows : rows.filter((r) => r.cause !== null);
  if (shown.length === 0) return null;
  return (
    <div className={styles["stack"]}>
      <h3 className={styles["heading"]}>{title}</h3>
      <List label={title}>{shown.slice(0, LISTED).map(render)}</List>
    </div>
  );
}
