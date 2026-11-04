import type { IsoDate } from "@sinew/domain";
import { buttonClassName, Card, EmptyState, ErrorState, Metric, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { formatNumber, formatSigned } from "../checkin/format";
import { readWeighIns, WEIGH_INS } from "../checkin/records";
import { useFormat } from "../icu/format";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { weightSummary } from "./today";
import styles from "./Today.module.css";

const CHECKIN_HREF = "/checkin";

/** The latest weight with its date, the 7-day mean and the change over a week; an invitation when today is not logged yet. */
export function Weight({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const { locale } = useLocale();
  const format = useFormat();
  const state = useCollection(runtime, WEIGH_INS);
  const read = useMemo(() => (state.status === "ready" ? readWeighIns(state.records) : null), [state]);
  const summary = useMemo(() => (read === null ? null : weightSummary(read.rows.map((row) => row.weighIn), today)), [read, today]);

  if (state.status === "failed") {
    return (
      <Section title={t("td.weight")}>
        <ErrorState title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }
  if (read === null || summary === null) {
    return (
      <Section title={t("td.weight")}>
        <Skeleton height="6rem" />
      </Section>
    );
  }

  const kg = (value: number): string => formatNumber(value, locale, 1);
  const { latest } = summary;
  const checkin = <Link className={buttonClassName("text")} to={CHECKIN_HREF}>{t("td.checkin")}</Link>;
  return (
    <Section title={t("td.weight")} action={checkin}>
      {latest === null ? (
        <EmptyState title={t("td.noWeight")} action={<Link className={buttonClassName("tonal")} to={CHECKIN_HREF}>{t("td.logWeight")}</Link>}>
          {t("td.noWeightBody")}
        </EmptyState>
      ) : (
        <Card>
          <div className={styles["tiles"]} role="group" aria-label={t("td.weight")}>
            <Metric
              label={t("td.lastWeight")}
              value={kg(latest.weightKg)}
              unit="kg"
              note={
                <>
                  <span>{summary.recordedToday ? t("td.today") : format.day(latest.day)}</span>
                  <ProvenanceBadge provenance="measured" label={t("td.measured")} />
                </>
              }
            />
            <Metric
              label={t("td.average")}
              value={summary.average === null ? null : kg(summary.average)}
              missing="?"
              unit="kg"
              {...(summary.weeklyChangeKg === null ? {} : { trend: fill(t("td.weekly"), { value: formatSigned(summary.weeklyChangeKg, locale, 1) }) })}
              note={
                summary.average === null ? (
                  <span>{t("td.noAverage")}</span>
                ) : (
                  <>
                    <span>{fill(t("td.samples"), { count: String(summary.samples) })}</span>
                    <ProvenanceBadge provenance="derived" label={t("td.derived")} />
                  </>
                )
              }
            />
          </div>
          {!summary.recordedToday && (
            <>
              <p className={styles["note"]}>{t("td.notToday")}</p>
              <div className={styles["actions"]}>
                <Link className={buttonClassName("tonal")} to={CHECKIN_HREF}>
                  {t("td.logWeight")}
                </Link>
              </div>
            </>
          )}
        </Card>
      )}
      {read.rejected > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(read.rejected) })}</p>}
    </Section>
  );
}
