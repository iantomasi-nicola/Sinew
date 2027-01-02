import type { IsoDate } from "@sinew/domain";
import { buttonClassName, Card, Section, Skeleton } from "@sinew/ui";
import { useMemo } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { mondayOf } from "../mealplan/mealplan";
import { weekBrief } from "../report/brief";
import { EnergyChart } from "../report/Cards";
import { useReportData } from "../report/data";
import { makeFmt } from "../report/format";
import { REPORT_MESSAGES } from "../report/messages";
import { buildWeekReport, isEmptyWeek } from "../report/report";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import styles from "./Today.module.css";

const REPORT_HREF = "/report";

/**
 * This week at a glance: the energy of each day against the goal and a few plain sentences, read from the same week report as `/report`
 * (no second calculation). It is a chunk of its own and sits last, so what it adds never pushes the parts the person came for. A week with
 * nothing recorded shows nothing: the other parts of Today already invite the first entry.
 */
export function Week({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const reportT = useCatalog(REPORT_MESSAGES);
  const { locale } = useLocale();
  const reserved = useReserved("week");
  const state = useReportData(runtime);
  const f = useMemo(() => makeFmt(locale, reportT), [locale, reportT]);
  const report = useMemo(() => (state.status === "ready" ? buildWeekReport({ ...state.data, week: mondayOf(today), today }) : null), [state, today]);
  const lines = useMemo(() => (report === null ? [] : weekBrief(report, f)), [report, f]);
  const link = (
    <Link className={buttonClassName("text")} to={REPORT_HREF}>
      {t("td.weekOpen")}
    </Link>
  );
  if (state.status === "failed") return null;
  if (report === null) {
    return (
      <Section title={t("td.week")} action={link}>
        <div className={styles["weekRoom"]} style={reserved.room} aria-busy="true">
          <Skeleton height="100%" />
        </div>
      </Section>
    );
  }
  if (isEmptyWeek(report) || report.nutrition.status !== "ready") return null;
  return (
    <Section title={t("td.week")} action={link}>
      <div ref={reserved.ref}>
        <Card level="plain">
          {report.nutrition.loggedDays > 0 && <EnergyChart nutrition={report.nutrition} f={f} />}
          {lines.length > 0 && (
            <ul className={styles["brief"]}>
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Section>
  );
}
