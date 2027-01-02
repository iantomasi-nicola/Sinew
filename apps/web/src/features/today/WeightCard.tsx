import type { IsoDate } from "@sinew/domain";
import { Button, buttonClassName, Card, ErrorState, Metric, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { WEIGHT_MAX_KG, WEIGHT_MIN_KG } from "../checkin/form";
import { formatNumber, parseDecimal } from "../checkin/format";
import { readWeighIns, WEIGH_INS } from "../checkin/records";
import { WeightField } from "../checkin/WeightField";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { WEIGHT_MESSAGES } from "./weight-messages";
import { useReserved } from "./reserved";
import { WEIGHT_STALE_DAYS, weightSummary } from "./today";
import type { SavedWeighIn } from "./weight-save";
import { SOURCE_KEY, submitLabel, WeighCaption, WeightFigures } from "./WeightParts";
import styles from "./Today.module.css";

const CHECKIN_HREF = "/checkin";

/** The trend loads after the card: it is drawn only with enough readings, and its place is kept meanwhile. */
const WeightTrend = lazy(() => import("./WeightTrend"));

/**
 * The weight of the morning, as one field: filled in with the last weight, moved with − and +, saved with the one button under it (which says
 * what it will save). Once today has a weight the card shows it with the mean of 7 days, the change of the week and, with enough readings, a
 * small trend. A weight that is not recent says how old it is, in words, and asks for a new one. Everything else of the day is in the Check-in.
 */
export default function WeightCard({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const w = useCatalog(WEIGHT_MESSAGES);
  const { locale } = useLocale();
  const state = useCollection(runtime, WEIGH_INS);
  const reserved = useReserved("weight");
  // `null` while the person has not touched the field: it then shows the last weight, and one tap confirms it.
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedWeighIn | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useMemo(() => (state.status === "ready" ? readWeighIns(state.records) : null), [state]);
  const summary = useMemo(() => (read === null ? null : weightSummary(read.rows.map((row) => row.weighIn), today)), [read, today]);

  if (state.status === "failed") {
    return (
      <Section title={t("td.weight")}>
        <ErrorState retry title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }
  if (read === null || summary === null) {
    return (
      <Section title={t("td.weight")}>
        <div className={styles["weightRoom"]} style={reserved.room} aria-busy="true">
          <Skeleton height="100%" />
        </div>
      </Section>
    );
  }

  const kg = (value: number): string => formatNumber(value, locale, 1);
  const { latest } = summary;
  const prefill = latest === null ? "" : formatNumber(latest.weightKg, locale, 1, 1);
  const value = typed ?? prefill;
  const parsed = parseDecimal(value);
  const stale = summary.daysAgo !== null && summary.daysAgo > WEIGHT_STALE_DAYS;

  const save = async (): Promise<void> => {
    if (busy) return;
    const range = { min: String(WEIGHT_MIN_KG), max: String(WEIGHT_MAX_KG) };
    if (parsed === null) return setError(w("errWeight"));
    if (parsed < WEIGHT_MIN_KG || parsed > WEIGHT_MAX_KG) return setError(fill(w("errWeightRange"), range));
    setBusy(true);
    setFailed(false);
    const { saveWeighIn } = await import("./weight-save");
    const written = await saveWeighIn(runtime, today, parsed);
    setBusy(false);
    if (written === null) return setFailed(true);
    setSaved(written);
    setTyped(null);
  };

  const undo = async (last: SavedWeighIn): Promise<void> => {
    const { undoWeighIn } = await import("./weight-save");
    if (!(await undoWeighIn(runtime, today, last))) return setFailed(true);
    setSaved(null);
    setFailed(false);
  };

  const checkin = <Link className={buttonClassName("text")} to={CHECKIN_HREF}>{w("checkin")}</Link>;
  return (
    <Section title={t("td.weight")} action={checkin}>
      <div ref={reserved.ref}>
        <Card level="plain">
          <div className={styles["weightCard"]} role="group" aria-label={t("td.weight")}>
            {summary.recordedToday && latest !== null ? (
              <div className={styles["weightDone"]}>
                <Metric
                  value={kg(latest.weightKg)}
                  unit="kg"
                  size="display"
                  note={
                    <>
                      <span>{saved === null ? w("todayWeight") : w("savedToday")}</span>
                      {summary.source !== null && <ProvenanceBadge provenance="measured" label={w(SOURCE_KEY[summary.source])} />}
                    </>
                  }
                />
                {saved !== null && (
                  <Button variant="text" busy={busy} onClick={() => void undo(saved)}>
                    {w("undo")}
                  </Button>
                )}
              </div>
            ) : (
              <form
                className={styles["weightForm"]}
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <WeightField
                  label={w("weightField")}
                  lessLabel={w("weightLess")}
                  moreLabel={w("weightMore")}
                  value={value}
                  onChange={(next) => {
                    setTyped(next);
                    setError(null);
                  }}
                  locale={locale}
                  fallbackKg={latest?.weightKg ?? null}
                  muted={typed === null && stale}
                  {...(error === null ? {} : { error })}
                />
                <WeighCaption summary={summary} stale={stale} />
                {/* Secondary: the one filled action of Oggi is «Segna mangiato» (SNW-7804). Nothing to save while the field is empty, or still holds an old weight nobody touched. */}
                <Button type="submit" variant="tonal" busy={busy} disabled={value.trim() === "" || (typed === null && stale)} className={styles["weightSubmit"]}>
                  {submitLabel(w, typed === null, typed === null && stale ? null : parsed, locale)}
                </Button>
              </form>
            )}
            {failed && (
              <p className={styles["note"]} role="alert">
                {w("saveFailed")}
              </p>
            )}
            <WeightFigures summary={summary} />
            {summary.chart !== null && (
              <div className={styles["figures"]}>
                <Suspense fallback={<div className={styles["trendRoom"]} aria-hidden="true" />}>
                  <WeightTrend chart={summary.chart} />
                </Suspense>
                <p className={styles["note"]}>{w("trendNote")}</p>
              </div>
            )}
          </div>
        </Card>
      </div>
      {read.rejected > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(read.rejected) })}</p>}
    </Section>
  );
}
