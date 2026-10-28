import type { LegacyApplySummary } from "@sinew/data";
import { ActionBar, Button, buttonClassName, Card, Disclosure, ErrorState, Facts, Section } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { download } from "../../components/download";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { useFlow, type Phase } from "./flow";
import styles from "./Import.module.css";
import { fill, IMPORT_MESSAGES } from "./messages";
import { buildReport, reportText } from "./report";

/** `/import/report` — step 4: progress while it writes, then the result and the report to share. */
export function Report() {
  const flow = useFlow();
  if (flow.plan === null) return <Navigate to="/import" replace state={{ lost: true }} />;
  // Nothing was confirmed in this visit: back to the confirmation, never straight to a write.
  if (flow.phase.kind === "idle") return <Navigate to="/import/confirm" replace />;
  return <ReportBody phase={flow.phase} />;
}

function ReportBody({ phase }: { readonly phase: Exclude<Phase, { kind: "idle" }> }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const flow = useFlow();
  const navigate = useNavigate();
  const number = new Intl.NumberFormat(locale);

  if (phase.kind === "running") {
    const percent = phase.total === 0 ? 100 : Math.round((phase.done / phase.total) * 100);
    return (
      <div className={`${styles["stack"]} ${styles["narrow"]}`}>
        <h2 className={styles["heading"]}>{t("report.running")}</h2>
        <div className={styles["meter"]} role="progressbar" aria-label={t("report.progressLabel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} style={{ "--progress": percent } as React.CSSProperties}>
          <span className={styles["meterFill"]} />
        </div>
        <p className={styles["lead"]} role="status">
          {fill(t("report.progress"), { done: number.format(phase.done), total: number.format(phase.total) })}
        </p>
        <p className={styles["note"]}>{t("report.dontClose")}</p>
      </div>
    );
  }

  if (phase.kind === "failed") {
    return (
      <div className={`${styles["stack"]} ${styles["narrow"]}`}>
        <ErrorState title={t("report.failedTitle")}>{fill(t("report.failedBody"), { collection: phase.error.collection, reason: phase.error.reason })}</ErrorState>
        <ActionBar
          primary={<Button onClick={flow.start}>{t("report.retry")}</Button>}
          tertiary={
            <Link className={buttonClassName("text")} to="/import/preview">
              {t("confirm.back")}
            </Link>
          }
        />
      </div>
    );
  }

  return <Done summary={phase.summary} at={phase.at} onRestart={() => { flow.reset(); void navigate("/import"); }} />;
}

function Done({ summary, at, onRestart }: { readonly summary: LegacyApplySummary; readonly at: Date; readonly onRestart: () => void }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const flow = useFlow();
  const number = new Intl.NumberFormat(locale);
  const [note, setNote] = useState<"copied" | "copyFailed" | "downloaded" | null>(null);
  const text = useMemo(() => (flow.plan === null ? "" : reportText(buildReport(flow.plan, summary, at))), [flow.plan, summary, at]);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setNote("copied");
    } catch {
      setNote("copyFailed");
    }
  }

  return (
    <div className={styles["stack"]}>
      <div className={styles["narrow"]} role="status">
        <h2 className={styles["heading"]}>{t("report.done")}</h2>
        <p className={styles["lead"]}>{t("report.doneBody")}</p>
      </div>
      <Card>
        <Facts
          items={[
            { label: t("report.created"), value: number.format(summary.created) },
            { label: t("report.updated"), value: number.format(summary.updated) },
            { label: t("report.unchanged"), value: number.format(summary.unchanged) },
            { label: t("report.kept"), value: number.format(summary.keptSinew) },
            { label: t("report.conflicts"), value: number.format(summary.conflicts.length) },
            { label: t("report.orphans"), value: number.format(summary.orphans.length) },
            { label: t("report.quarantined"), value: number.format(summary.quarantined) },
          ]}
        />
      </Card>
      <Section title={t("report.share")} description={t("report.shareBody")}>
        <ActionBar
          secondary={
            <>
              <Button
                variant="tonal"
                onClick={() => {
                  download(text, `sinew-import-report-${at.toISOString().slice(0, 10)}.json`);
                  setNote("downloaded");
                }}
              >
                {t("report.download")}
              </Button>
              <Button variant="tonal" onClick={() => void copy()}>
                {t("report.copy")}
              </Button>
            </>
          }
        />
        {note !== null && (
          <p className={note === "copyFailed" ? styles["error"] : styles["lead"]} role="status">
            {t(note === "copied" ? "report.copied" : note === "copyFailed" ? "report.copyFailed" : "report.downloaded")}
          </p>
        )}
        <Disclosure title={t("report.show")}>
          <pre className={styles["reportText"]}>{text}</pre>
        </Disclosure>
      </Section>
      <ActionBar
        primary={
          <Link className={buttonClassName("filled")} to="/foods">
            {t("report.openFoods")}
          </Link>
        }
        secondary={
          summary.quarantined > 0 ? (
            <Link className={buttonClassName("tonal")} to="/settings">
              {t("report.openQuarantine")}
            </Link>
          ) : undefined
        }
        tertiary={
          <Button variant="text" onClick={onRestart}>
            {t("report.restart")}
          </Button>
        }
      />
    </div>
  );
}
