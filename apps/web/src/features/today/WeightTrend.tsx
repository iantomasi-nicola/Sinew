import { Sparkline } from "@sinew/ui";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { formatNumber, formatShortDay } from "../checkin/format";
import { fill } from "../pantry/format";
import { WEIGHT_TREND_MESSAGES } from "./weight-trend-messages";
import type { WeightSummary } from "./today";

/** The last 30 days: the 7-day mean as the line, the weigh-ins as quiet dots, the same data as a table for who cannot see it. */
export default function WeightTrend({ chart }: { readonly chart: NonNullable<WeightSummary["chart"]> }) {
  const t = useCatalog(WEIGHT_TREND_MESSAGES);
  const { locale } = useLocale();
  const means = chart.points.flatMap((p) => (p.average === null ? [] : [p.average]));
  const kg = (value: number): string => formatNumber(value, locale, 1);
  const from = means[0];
  const to = means.at(-1);
  const label = from === undefined || to === undefined ? t("chartEmpty") : fill(t("chartLabel"), { from: kg(from), to: kg(to) });
  return (
    <Sparkline
      wide
      label={label}
      headers={{ point: t("chartDay"), value: t("chartAverage") }}
      missingLabel={t("chartMissing")}
      loadingLabel={t("chartLoading")}
      emptyLabel={t("chartEmpty")}
      formatValue={kg}
      points={chart.points.map((p) => ({ label: formatShortDay(p.day, locale), value: p.average }))}
      scatter={{ header: t("chartRaw"), points: chart.points.map((p) => ({ label: formatShortDay(p.day, locale), value: p.raw })) }}
    />
  );
}
