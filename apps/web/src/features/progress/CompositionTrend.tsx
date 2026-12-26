import { BODY_COMPOSITION_SETTINGS_COLLECTION, findBodyCompositionSettings, scaleMeasurementFromData } from "@sinew/data";
import type { IsoDate, ScaleMeasurement } from "@sinew/domain";
import { Callout, Card, LineChart, ProvenanceBadge } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { fill, formatNumber, formatShortDay } from "../checkin/format";
import { compositionTrend } from "../scale/composition";
import { SCALE_MEASUREMENTS_COLLECTION } from "../scale/record";
import { PROFILE_COLLECTION, readProfile } from "./profile";
import { PROGRESS_MESSAGES } from "./messages";
import styles from "./Progress.module.css";

/** Weeks of the estimate shown: about two months, enough to see a direction without drawing a line through noise. */
const TREND_WEEKS = 8;
/** A direction needs at least this many weekly points; fewer are said, not drawn. */
const MIN_POINTS = 2;

/**
 * The body-composition estimate over time (SNW-1242), beside the weight: one point per week of the SAME estimate the scale card gives
 * (SCI-BC-04, in-protocol mornings only), with the range between the equations as the band. It appears only when the person turned the
 * estimate on; it is a range of a weak method, so it says so.
 */
export function CompositionTrend({ runtime, locale }: { readonly runtime: AppRuntime; readonly locale: string }) {
  const t = useCatalog(PROGRESS_MESSAGES);
  const raw = useCollection(runtime, SCALE_MEASUREMENTS_COLLECTION);
  const settings = useCollection(runtime, BODY_COMPOSITION_SETTINGS_COLLECTION);
  const profile = useCollection(runtime, PROFILE_COLLECTION);
  const ready = raw.status === "ready" && settings.status === "ready" && profile.status === "ready";
  const trend = useMemo(() => {
    if (raw.status !== "ready" || settings.status !== "ready" || profile.status !== "ready") return null;
    const measurements = raw.records.filter((r) => !r.deleted).flatMap((r): ScaleMeasurement[] => {
      const read = scaleMeasurementFromData(r.data);
      return read.ok ? [read.value] : [];
    });
    return compositionTrend(measurements, findBodyCompositionSettings(settings.records), readProfile(profile.records), TREND_WEEKS);
  }, [raw, settings, profile]);

  if (!ready || trend === null || trend.kind === "off" || trend.kind === "no-data") return null;
  if (trend.kind === "needs-profile") {
    return (
      <Card>
        <h2 className={styles["heading"]}>{t("progress.composition")}</h2>
        <Callout flat>
          {t("progress.compositionProfile")} <Link to="/energy/profile">{t("progress.compositionToProfile")}</Link>
        </Callout>
      </Card>
    );
  }
  const points = trend.points;
  const last = points.at(-1);
  return (
    <Card>
      <h2 className={styles["heading"]}>{t("progress.composition")}</h2>
      {points.length < MIN_POINTS || last === undefined ? (
        <p className={styles["small"]}>{t("progress.compositionFew")}</p>
      ) : (
        <>
          <LineChart
            label={fill(t("progress.compositionChart"), { weeks: points.length })}
            xHeader={t("progress.chart.weekEnding")}
            missingLabel={t("progress.chart.missing")}
            emptyLabel={t("progress.chart.empty")}
            loadingLabel={t("progress.chart.loading")}
            tableLabel={t("progress.chart.table")}
            hintLabel={t("progress.chart.hint")}
            formatX={(iso) => formatShortDay(iso as IsoDate, locale)}
            formatY={(v) => formatNumber(v, locale, 1)}
            series={[
              { id: "centre", label: t("progress.compositionCentre"), points: points.map((p) => ({ x: p.end, y: p.bodyFat })) },
              { id: "low", label: t("progress.compositionLow"), points: points.map((p) => ({ x: p.end, y: p.low })) },
              { id: "high", label: t("progress.compositionHigh"), points: points.map((p) => ({ x: p.end, y: p.high })) },
            ]}
          />
          <p className={styles["small"]}>
            <ProvenanceBadge provenance="estimated" label={t("energy.provenance.estimated")} />{" "}
            {fill(t("progress.compositionNote"), { low: formatNumber(last.low, locale, 1), high: formatNumber(last.high, locale, 1) })}
          </p>
        </>
      )}
    </Card>
  );
}
