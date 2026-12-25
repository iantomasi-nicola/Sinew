import type { IsoDate } from "@sinew/domain";
import { buttonClassName, Card, EmptyState, ErrorState, Facts, Metric, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { formatNumber, formatSigned } from "../checkin/format";
import { readWeighIns, WEIGH_INS } from "../checkin/records";
import { useFormat } from "../icu/format";
import { ICU_CORE } from "../icu/messages-core";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import { weightSummary } from "./today";
import styles from "./Today.module.css";

const CHECKIN_HREF = "/checkin";

const QuickWeight = lazy(async () => ({ default: (await import("./QuickWeight")).QuickWeight }));

/** The latest weight with its date, the 7-day mean and the change over a week; a field to type today's when it is not logged yet. */
export function Weight({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const { locale } = useLocale();
  const format = useFormat(ICU_CORE);
  const state = useCollection(runtime, WEIGH_INS);
  const reserved = useReserved("weight");
  // Once a weight was typed here the part stays, closed, to say it is saved and to take it back.
  const [typed, setTyped] = useState(false);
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
  const sameAsAverage = summary.average !== null && latest !== null && kg(summary.average) === kg(latest.weightKg);
  const checkin = <Link className={buttonClassName("text")} to={CHECKIN_HREF}>{t("td.checkin")}</Link>;
  return (
    <Section title={t("td.weight")} action={checkin}>
      <div ref={reserved.ref}>
      <Card>
        {latest === null ? (
          <EmptyState bare title={t("td.noWeight")}>{t("td.noWeightBody")}</EmptyState>
        ) : (
          <div className={styles["hero"]} role="group" aria-label={t("td.weight")}>
            <Metric
              label={t("td.lastWeight")}
              value={kg(latest.weightKg)}
              unit="kg"
              size="display"
              {...(summary.weeklyChangeKg === null ? {} : { trend: fill(t("td.weekly"), { value: formatSigned(summary.weeklyChangeKg, locale, 1) }) })}
              note={
                <>
                  <span>{summary.recordedToday ? t("td.today") : format.day(latest.day)}</span>
                  <ProvenanceBadge provenance="measured" label={t("td.measured")} />
                </>
              }
            />
            {/* The mean is one quiet row under the latest weight, not a tile of its own: when it equals the latest weight it says so instead of repeating the number. */}
            {summary.average === null ? (
              <p className={styles["note"]}>{t("td.noAverage")}</p>
            ) : (
              <Facts
                items={[
                  {
                    label: t("td.average"),
                    value: sameAsAverage ? t("td.sameAsLast") : `${kg(summary.average)} kg`,
                    note: (
                      <span className={styles["inline"]}>
                        <span>{fill(t("td.samples"), { count: String(summary.samples) })}</span>
                        <ProvenanceBadge provenance="derived" label={t("td.derived")} />
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </div>
        )}
        {(!summary.recordedToday || typed) && (
          <Suspense fallback={<Skeleton height="4.25rem" />}>
            <QuickWeight runtime={runtime} today={today} open={!summary.recordedToday} onSave={() => setTyped(true)} />
          </Suspense>
        )}
      </Card>
      </div>
      {read.rejected > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(read.rejected) })}</p>}
    </Section>
  );
}
