import type { LegacyApplySummary } from "@sinew/data";
import type { PhotoOutcome } from "./photos";
import { ActionBar, Button, buttonClassName, Card, Disclosure, ErrorState, Facts, List, ListItem, Section } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { download } from "../../components/download";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Comparison } from "./Comparison";
import { useFlow, type Phase } from "./flow";
import styles from "./Import.module.css";
import { SupportDetail } from "../../components/SupportDetail";
import { fill, IMPORT_MESSAGES, labelOf } from "./messages";
import { buildReport, familyRows, reportText } from "./report";
import { numberFormat } from "../../i18n/intl";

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
  const number = numberFormat(locale);

  if (phase.kind === "running") {
    const percent = phase.total === 0 ? 100 : Math.round((phase.done / phase.total) * 100);
    return (
      <div className={styles["stack"]}>
        <h2 className={styles["heading"]}>{t("report.running")}</h2>
        <div className={styles["meter"]} role="progressbar" aria-label={t("report.progressLabel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} style={{ "--progress": percent } as React.CSSProperties}>
          <span className={styles["meterFill"]} />
        </div>
        <p className={styles["lead"]} role="status">
          {phase.stopping ? t("report.stopping") : fill(t(phase.stage === "photos" ? "report.progressPhotos" : "report.progress"), { done: number.format(phase.done), total: number.format(phase.total) })}
        </p>
        <p className={styles["note"]}>{t("report.dontClose")}</p>
        <ActionBar tertiary={<Button variant="text" disabled={phase.stopping} onClick={flow.stop}>{t("report.stop")}</Button>} />
      </div>
    );
  }

  if (phase.kind === "failed") {
    return (
      <div className={styles["stack"]}>
        <ErrorState title={t("report.failedTitle")}>{t("report.failedBody")}<SupportDetail detail={`${phase.error.collection}: ${phase.error.reason}`} /></ErrorState>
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

  return <Done summary={phase.summary} photos={phase.photos} interrupted={phase.interrupted} at={phase.at} onRestart={() => { flow.reset(); void navigate("/import"); }} />;
}

function Done({ summary, photos, interrupted, at, onRestart }: { readonly summary: LegacyApplySummary; readonly photos: PhotoOutcome | null; readonly interrupted: boolean; readonly at: Date; readonly onRestart: () => void }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const flow = useFlow();
  const number = numberFormat(locale);
  const [note, setNote] = useState<"copied" | "copyFailed" | "downloaded" | null>(null);
  const text = useMemo(() => (flow.plan === null ? "" : reportText(buildReport(flow.plan, summary, at, { photos, interrupted }))), [flow.plan, summary, at, photos, interrupted]);
  /** What came in, then what did not simply come in: only the non-zero parts are said. */
  const parts = (f: (typeof families)[number]): string[] =>
    [
      fill(t("report.familyImported"), { n: number.format(f.imported) }),
      f.quarantined > 0 ? fill(t("report.familyQuarantined"), { n: number.format(f.quarantined) }) : "",
      f.discarded > 0 ? fill(t("report.familyDiscarded"), { n: number.format(f.discarded) }) : "",
      f.skipped > 0 ? fill(t("report.familySkipped"), { n: number.format(f.skipped) }) : "",
    ].filter((part) => part !== "");
  const families = useMemo(() => (flow.plan === null ? [] : familyRows(flow.plan)), [flow.plan]);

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
      <div role="status">
        <h2 className={styles["heading"]}>{t(interrupted ? "report.interruptedTitle" : "report.done")}</h2>
        <p className={styles["lead"]}>{t(interrupted ? "report.interruptedBody" : "report.doneBody")}</p>
      </div>
      {interrupted && <ActionBar primary={<Button onClick={flow.start}>{t("report.resume")}</Button>} />}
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
      <Section title={t("report.families")} description={t("report.familiesBody")}>
        <List label={t("report.families")}>
          {families.map((f) => (
            <ListItem
              key={f.area}
              title={labelOf(t, "area", f.area)}
              description={parts(f).join(" · ")}
            />
          ))}
        </List>
      </Section>
      {flow.source !== null && flow.plan !== null && <Comparison text={flow.source.text} plan={flow.plan} />}
      {photos !== null && (
        <Section title={t("report.photos")} description={t("report.photosNote")}>
          <Facts
            items={[
              { label: t("report.photosCreated"), value: number.format(photos.created) },
              { label: t("report.photosAlready"), value: number.format(photos.already) },
              { label: t("report.photosDeleted"), value: number.format(photos.deleted) },
              { label: t("report.photosFailed"), value: number.format(photos.failed.length) },
            ]}
          />
        </Section>
      )}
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
      <UndoSection />
      <ActionBar
        primary={
          <Link className={buttonClassName("filled")} to="/foods">
            {t("report.openFoods")}
          </Link>
        }
        secondary={
          summary.quarantined > 0 || summary.conflicts.length > 0 ? (
            <Link className={buttonClassName("tonal")} to="/settings/import/quarantine">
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

/** Take the import back: only after something was written in this visit, with an explicit second tap. */
function UndoSection() {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const { undo, undoImport } = useFlow();
  const [asking, setAsking] = useState(false);
  const number = numberFormat(locale);
  if (undo.status === "unavailable") return null;
  if (undo.status === "running") return <p className={styles["lead"]} role="status">{t("report.undoRunning")}</p>;
  if (undo.status === "done") {
    const s = undo.summary;
    return (
      <p className={styles["lead"]} role="status">
        {fill(t("report.undoDone"), { removed: number.format(s.removed), restored: number.format(s.restored), quarantine: number.format(s.quarantineRemoved + s.quarantineRestored) })}
      </p>
    );
  }
  return (
    <Section title={t("report.undoTitle")} description={t("report.undoBody")}>
      {undo.status === "failed" && (
        <div className={styles["stack"]}>
          <p className={styles["error"]} role="status">{t("report.undoFailed")}</p>
          <SupportDetail detail={undo.reason} />
        </div>
      )}
      {asking ? (
        <ActionBar
          primary={<Button onClick={() => { setAsking(false); undoImport(); }}>{t("report.undoConfirm")}</Button>}
          tertiary={<Button variant="text" onClick={() => setAsking(false)}>{t("report.undoKeep")}</Button>}
        />
      ) : (
        <ActionBar secondary={<Button variant="tonal" onClick={() => setAsking(true)}>{t("report.undo")}</Button>} />
      )}
    </Section>
  );
}
