import { addDays, isIsoDate, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, Chevron, EmptyState, ErrorState, GapList, IconButton, List, ListItem, PageHeader, Sheet, Skeleton } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Icon } from "../../icons/Icon";
import { fill, todayIso } from "../checkin/format";
import { mondayOf } from "../mealplan/mealplan";
import { shareText } from "../shopping/share";
import { BodyCard, BriefCard, HabitsCard, HealthCard, NutritionCard, reportGaps, SpendingCard, TrainingCard } from "./Cards";
import { useReportData, type ReportData } from "./data";
import { makeFmt, type Fmt } from "./format";
import { REPORT_MESSAGES } from "./messages";
import { buildWeekReport, isEmptyWeek, type WeekReport } from "./report";
import { weekBrief } from "./brief";
import { reportTable } from "./csv";
import { reportText } from "./share";
import { download } from "../../components/download";
import { toCsv } from "@sinew/data";
import styles from "./Report.module.css";

/** `/report` — the week, Monday to Sunday: eaten against the limits, training, body, spending and the rhythm of the habits. */
export function Report() {
  const t = useCatalog(REPORT_MESSAGES);
  const [params] = useSearchParams();
  const sharing = params.get("sheet") === "share";
  return (
    <>
      <PageHeader
        title={t("report.title")}
        subtitle={t("report.lead")}
        action={
          <Link className={buttonClassName("tonal")} to={`/report?${new URLSearchParams({ ...(params.get("week") === null ? {} : { week: params.get("week") ?? "" }), sheet: "share" }).toString()}`}>
            {t("report.share")}
          </Link>
        }
      />
      <WithRuntime>{(runtime) => <ReportLoader runtime={runtime} sharing={sharing} />}</WithRuntime>
    </>
  );
}

function ReportLoader({ runtime, sharing }: { readonly runtime: AppRuntime; readonly sharing: boolean }) {
  const t = useCatalog(REPORT_MESSAGES);
  const state = useReportData(runtime);
  if (state.status === "failed") return <ErrorState retry title={t("report.failed")}>{t("report.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <ReportView today={todayIso(runtime.data.ctx.now())} data={state.data} sharing={sharing} />;
}

function ReportView({ today, data, sharing }: { readonly today: IsoDate; readonly data: ReportData; readonly sharing: boolean }) {
  const t = useCatalog(REPORT_MESSAGES);
  const { locale } = useLocale();
  const [params] = useSearchParams();
  const wanted = params.get("week");
  const week = wanted !== null && isIsoDate(wanted) ? mondayOf(wanted) : mondayOf(today);
  const f = useMemo(() => makeFmt(locale, t), [locale, t]);
  const report = useMemo(() => buildWeekReport({ ...data, week, today }), [data, week, today]);
  const thisMonday = mondayOf(today);
  const href = (monday: IsoDate): string => `/report?week=${monday}`;
  const brief = useMemo(() => weekBrief(report, f), [report, f]);
  const gaps = useMemo(() => reportGaps(report, f), [report, f]);

  return (
    <>
      <nav className={styles["weekNav"]} aria-label={t("report.week")}>
        <WeekStep to={href(addDays(week, -7))} label={t("report.prev")} icon="back" />
        <p className={styles["weekLabel"]} aria-live="polite">
          {fill(t("report.weekOf"), { from: f.day(report.monday), to: f.day(report.sunday) })}
        </p>
        <WeekStep to={href(addDays(week, 7))} label={t("report.next")} icon="forward" disabled={week >= thisMonday} />
        {week !== thisMonday && (
          <Link className={buttonClassName("text")} to="/report">
            {t("report.thisWeek")}
          </Link>
        )}
      </nav>
      {data.rejected > 0 && <p className={styles["small"]}>{fill(t("report.rejected"), { count: data.rejected })}</p>}
      {week > thisMonday ? (
        <EmptyState title={t("report.futureTitle")}>{t("report.futureBody")}</EmptyState>
      ) : isEmptyWeek(report) ? (
        <EmptyState
          title={t("report.emptyTitle")}
          action={
            <Link className={buttonClassName("tonal")} to="/meals">
              {t("report.toMeals")}
            </Link>
          }
        >
          {t("report.emptyBody")}
        </EmptyState>
      ) : (
        <div className={styles["cards"]}>
          <div className={styles["wide"]}>
            <BriefCard lines={brief} f={f} />
          </div>
          <NutritionCard nutrition={report.nutrition} foods={data.foods} f={f} />
          <TrainingCard training={report.training} f={f} />
          <BodyCard body={report.body} f={f} />
          {report.health !== null && <HealthCard health={report.health} f={f} />}
          <SpendingCard spending={report.spending} f={f} />
          <div className={styles["wide"]}>
            <HabitsCard habits={report.habits} f={f} />
          </div>
        </div>
      )}
      {week <= thisMonday && !isEmptyWeek(report) && (
        <GapList title={t("report.gaps")} items={gaps.map((gap) => ({ id: gap.to, title: <Link to={gap.to}>{gap.heading}</Link>, lines: [gap.title, gap.body] }))} />
      )}
      <List>
        <ListItem title={<Link to="/progress/photos">{t("report.photos")}</Link>} description={report.photos > 0 ? f.tf("report.photosWeek", { count: report.photos }) : t("report.photosBody")} action={<Chevron />} />
      </List>
      {sharing && <ShareSheet report={report} f={f} closeTo={`/report?week=${week}`} />}
    </>
  );
}

function WeekStep({ to, label, icon, disabled = false }: { readonly to: string; readonly label: string; readonly icon: "back" | "forward"; readonly disabled?: boolean }) {
  const navigate = useNavigate();
  return (
    <IconButton label={label} variant="tonal" disabled={disabled} onClick={() => void navigate(to)}>
      <Icon name={icon} />
    </IconButton>
  );
}

/** The summary as text, ready to send or keep: the system share sheet where there is one, the clipboard otherwise. */
function ShareSheet({ report, f, closeTo }: { readonly report: WeekReport; readonly f: Fmt; readonly closeTo: string }) {
  const navigate = useNavigate();
  const { t } = f;
  const text = useMemo(() => reportText(report, f), [report, f]);
  const [said, setSaid] = useState<string | null>(null);
  const canShare = typeof navigator.share === "function";
  const close = (): void => void navigate(closeTo, { replace: true });
  // Italian spreadsheets read «;» with a decimal comma; the byte order mark lets Excel read the accents.
  const csv = (): void => {
    const italian = f.locale.startsWith("it");
    download(toCsv(reportTable(report, f), { delimiter: italian ? ";" : ",", decimal: italian ? "," : ".", bom: true }), `sinew-report-${report.monday}.csv`, "text/csv");
  };

  const share = async (): Promise<void> => {
    const result = await shareText(f.tf("report.text.title", { from: f.day(report.monday), to: f.day(report.sunday) }), text);
    if (result === "failed") setSaid(t("report.shareFailed"));
    else if (result !== "cancelled") setSaid(t(result === "shared" ? "report.shared" : "report.copied"));
  };
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid(t("report.copied"));
    } catch {
      setSaid(t("report.shareFailed"));
    }
  };

  return (
    <Sheet
      title={t("report.shareTitle")}
      subtitle={t("report.shareSubtitle")}
      closeLabel={t("report.close")}
      onClose={close}
      actions={
        <ActionBar
          label={t("report.shareTitle")}
          secondary={canShare ? <Button variant="tonal" onClick={() => void copy()}>{t("report.shareCopy")}</Button> : undefined}
          primary={<Button variant="filled" onClick={() => void (canShare ? share() : copy())}>{t(canShare ? "report.shareDo" : "report.shareCopy")}</Button>}
        />
      }
    >
      <pre className={styles["text"]} tabIndex={0} aria-label={t("report.shareSubtitle")}>{text}</pre>
      <Button variant="text" onClick={csv}>{t("report.shareCsv")}</Button>
      {report.health !== null && <p className={styles["small"]}>{t("report.health.notShared")}</p>}
      {said !== null && (
        <div role="status">
          <Callout>{said}</Callout>
        </div>
      )}
    </Sheet>
  );
}
