import type { WeighInSource } from "@sinew/domain";
import { Facts, ProvenanceBadge } from "@sinew/ui";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { formatNumber, formatSigned } from "../checkin/format";
import { useFormat } from "../icu/format";
import { ICU_CORE } from "../icu/messages-core";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES, type TodayKey } from "./messages";
import type { WeightSummary } from "./today";
import styles from "./Today.module.css";

/** The words for where a weight came from: provenance is said, not just drawn. */
export const SOURCE_KEY = { manual: "td.srcManual", scale: "td.srcScale", intervals: "td.srcIntervals" } as const satisfies Record<WeighInSource, TodayKey>;

/**
 * What the one button will do, in its own words: «Conferma 80,0 kg» for the weight that is already in the field, «Salva 80,2 kg» for one
 * that was changed, a plain «Salva» while there is nothing to save.
 */
export function submitLabel(t: (key: TodayKey) => string, untouched: boolean, kg: number | null, locale: string): string {
  if (kg === null) return t("td.save");
  const value = formatNumber(kg, locale, 2, 1);
  return fill(t(untouched ? "td.confirmValue" : "td.saveValue"), { value });
}

/** Under the field: when the last weight was taken and how (or the first invitation); an old weight is named as old, and asks for a new one. */
export function WeighCaption({ summary, stale }: { readonly summary: WeightSummary; readonly stale: boolean }) {
  const t = useCatalog(TODAY_MESSAGES);
  const format = useFormat(ICU_CORE);
  const { latest, daysAgo, source } = summary;
  if (latest === null || daysAgo === null) return <p className={styles["note"]}>{t("td.firstWeigh")}</p>;
  const when = daysAgo === 1 ? t("td.whenYesterday") : fill(t("td.whenDays"), { count: String(daysAgo) });
  return (
    <div className={styles["weighCaption"]}>
      <p className={styles["note"]}>
        <span>{fill(t("td.lastWeigh"), { when, date: format.day(latest.day) })}</span>
        {source !== null && <ProvenanceBadge provenance="measured" label={t(SOURCE_KEY[source])} />}
      </p>
      {stale && <p className={styles["ask"]}>{t("td.askWeigh")}</p>}
    </div>
  );
}

/** The mean of 7 days and the change of the week, or what is missing for them in one line that says what unlocks them. */
export function WeightFigures({ summary }: { readonly summary: WeightSummary }) {
  const t = useCatalog(TODAY_MESSAGES);
  const { locale } = useLocale();
  const { latest, average } = summary;
  if (latest === null) return null;
  if (average === null) return <p className={styles["note"]}>{summary.samples === 0 ? t("td.needAverageNone") : t("td.needAverageOne")}</p>;
  const kg = (value: number): string => formatNumber(value, locale, 1);
  // When the mean is the weight above it, it says so instead of repeating the number.
  const same = kg(average) === kg(latest.weightKg);
  return (
    <div className={styles["figures"]}>
      <Facts
        items={[
          { label: t("td.average"), value: same ? t("td.sameAsLast") : `${kg(average)} kg` },
          ...(summary.weeklyChangeKg === null ? [] : [{ label: t("td.change"), value: `${formatSigned(summary.weeklyChangeKg, locale, 1)} kg` }]),
        ]}
      />
      {/* What the figures rest on, once, in words: how many weigh-ins, that they are worked out, and what the change is compared with. */}
      <p className={styles["note"]}>
        <span className={styles["inline"]}>
          <span>{fill(t("td.samples"), { count: String(summary.samples) })}</span>
          <ProvenanceBadge provenance="derived" label={t("td.averageDerived")} />
        </span>
        {summary.weeklyChangeKg !== null && <span>{t("td.changeNote")}</span>}
      </p>
    </div>
  );
}
