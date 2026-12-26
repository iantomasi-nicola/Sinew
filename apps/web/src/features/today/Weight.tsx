import { putRecord, removeRecord, weighInToData } from "@sinew/data";
import { createWeighIn, type IsoDate } from "@sinew/domain";
import { Button, buttonClassName, Card, ErrorState, Metric, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { WEIGHT_MAX_KG, WEIGHT_MIN_KG } from "../checkin/form";
import { formatNumber, parseDecimal } from "../checkin/format";
import { readWeighIns, WEIGH_INS } from "../checkin/records";
import { CHECKIN_SKIPS, readSkips, skipToData } from "../checkin/skips";
import { WeightField } from "../checkin/WeightField";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import { WEIGHT_STALE_DAYS, weightSummary } from "./today";
import { SOURCE_KEY, submitLabel, WeighCaption, WeightFigures, WeightTrend } from "./WeightParts";
import styles from "./Today.module.css";

const CHECKIN_HREF = "/checkin";

/** What one «Annulla» puts back: the weigh-in just written, and the «I record nothing today» it took away. */
interface Saved {
  readonly id: string;
  readonly skip: string | null;
}

/**
 * The weight of the morning, as one field: filled in with the last weight, moved with − and +, saved with the one button under it (which says
 * what it will save). Once today has a weight the card shows it with the mean of 7 days, the change of the week and, with enough readings, a
 * small trend. A weight that is not recent says how old it is, in words, and asks for a new one. Everything else of the day is in the Check-in.
 */
export function Weight({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const { locale } = useLocale();
  const state = useCollection(runtime, WEIGH_INS);
  const reserved = useReserved("weight");
  // `null` while the person has not touched the field: it then shows the last weight, and one tap confirms it.
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useMemo(() => (state.status === "ready" ? readWeighIns(state.records) : null), [state]);
  const summary = useMemo(() => (read === null ? null : weightSummary(read.rows.map((row) => row.weighIn), today)), [read, today]);
  const ctx = runtime.data.ctx;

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
    if (parsed === null) return setError(t("td.errWeight"));
    if (parsed < WEIGHT_MIN_KG || parsed > WEIGHT_MAX_KG) return setError(fill(t("td.errWeightRange"), range));
    setBusy(true);
    setFailed(false);
    const id = ctx.newId();
    const made = createWeighIn({ id, day: today, weightKg: parsed, source: "manual" });
    const written = made.ok ? await putRecord(ctx, { collection: WEIGH_INS, id }, weighInToData(made.value)) : null;
    if (written === null || !written.ok) {
      setBusy(false);
      setFailed(true);
      return;
    }
    // A day with something recorded is no longer a skipped day (the Check-in does the same).
    const skip = readSkips(await ctx.store.list(CHECKIN_SKIPS)).skips.get(today)?.id ?? null;
    if (skip !== null) await removeRecord(ctx, { collection: CHECKIN_SKIPS, id: skip });
    setBusy(false);
    setSaved({ id, skip });
    setTyped(null);
  };

  const undo = async (last: Saved): Promise<void> => {
    const removed = await removeRecord(ctx, { collection: WEIGH_INS, id: last.id });
    if (!removed.ok) return setFailed(true);
    if (last.skip !== null) await putRecord(ctx, { collection: CHECKIN_SKIPS, id: last.skip }, skipToData(today));
    setSaved(null);
    setFailed(false);
  };

  const checkin = <Link className={buttonClassName("text")} to={CHECKIN_HREF}>{t("td.checkin")}</Link>;
  return (
    <Section title={t("td.weight")} action={checkin}>
      <div ref={reserved.ref}>
        <Card>
          <div className={styles["weightCard"]} role="group" aria-label={t("td.weight")}>
            {summary.recordedToday && latest !== null ? (
              <div className={styles["weightDone"]}>
                <Metric
                  value={kg(latest.weightKg)}
                  unit="kg"
                  size="display"
                  note={
                    <>
                      <span>{saved === null ? t("td.todayWeight") : t("td.savedToday")}</span>
                      {summary.source !== null && <ProvenanceBadge provenance="measured" label={t(SOURCE_KEY[summary.source])} />}
                    </>
                  }
                />
                {saved !== null && (
                  <Button variant="text" busy={busy} onClick={() => void undo(saved)}>
                    {t("td.undo")}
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
                  label={t("td.weightField")}
                  lessLabel={t("td.weightLess")}
                  moreLabel={t("td.weightMore")}
                  value={value}
                  onChange={(next) => {
                    setTyped(next);
                    setError(null);
                  }}
                  locale={locale}
                  fallbackKg={latest?.weightKg ?? null}
                  {...(error === null ? {} : { error })}
                />
                <WeighCaption summary={summary} stale={stale} />
                {/* Nothing to save while the field is empty, or still holds an old weight nobody touched. */}
                <Button type="submit" variant="filled" busy={busy} disabled={value.trim() === "" || (typed === null && stale)} className={styles["weightSubmit"]}>
                  {submitLabel(t, typed === null, typed === null && stale ? null : parsed, locale)}
                </Button>
              </form>
            )}
            {failed && (
              <p className={styles["note"]} role="alert">
                {t("td.saveFailed")}
              </p>
            )}
            <WeightFigures summary={summary} />
            {summary.chart !== null && <WeightTrend chart={summary.chart} />}
          </div>
        </Card>
      </div>
      {read.rejected > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(read.rejected) })}</p>}
    </Section>
  );
}
