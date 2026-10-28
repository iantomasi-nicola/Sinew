import { BACKUP_FORMAT, importBackup, restoreBackup, undoRestore, type BackupError, type ImportSummary, type RestoreSummary } from "@sinew/data";
import { ActionBar, Button, Card, ErrorState, Facts, PageHeader } from "@sinew/ui";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../components/BackLink";
import { z } from "zod";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES, type DataKey } from "../i18n/data-messages";
import { useLocale, useT } from "../i18n/LocaleProvider";
import styles from "./Account.module.css";
import page from "./Page.module.css";

/** Just enough of the file to show what it holds before anything is imported; the data layer checks the rest, row by row. */
const HeaderSchema = z.object({ format: z.literal(BACKUP_FORMAT), exportedAt: z.number().int().nonnegative(), records: z.array(z.unknown()) });

interface Chosen {
  readonly name: string;
  readonly size: number;
  readonly text: string;
  /** `null` when the file is not a Sinew backup at all. */
  readonly header: { readonly exportedAt: number; readonly records: number } | null;
}

type Outcome =
  | { readonly kind: "merged"; readonly summary: ImportSummary }
  | { readonly kind: "replaced"; readonly summary: RestoreSummary }
  | { readonly kind: "undone" }
  | { readonly kind: "failed"; readonly error: BackupError };

function readHeader(text: string): Chosen["header"] {
  try {
    const parsed = HeaderSchema.safeParse(JSON.parse(text));
    return parsed.success ? { exportedAt: parsed.data.exportedAt, records: parsed.data.records.length } : null;
  } catch {
    return null;
  }
}

export function Restore() {
  const t = useCatalog(DATA_MESSAGES);
  const shell = useT();
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{shell("nav.settings")}</BackLink>} title={t("restore.title")} subtitle={t("restore.intro")} />
      <WithRuntime>{(runtime) => <RestoreBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function RestoreBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const { locale } = useLocale();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function pick(file: File | undefined): Promise<void> {
    setOutcome(null);
    setConfirming(false);
    setUnreadable(false);
    setChosen(null);
    if (file === undefined) return;
    try {
      const text = await file.text();
      setChosen({ name: file.name, size: file.size, text, header: readHeader(text) });
    } catch {
      setUnreadable(true);
    }
  }

  async function run(mode: "merge" | "replace", text: string): Promise<void> {
    setWorking(true);
    setConfirming(false);
    try {
      if (mode === "merge") {
        const result = await importBackup(runtime.data.ctx, text);
        setOutcome(result.ok ? { kind: "merged", summary: result.value } : { kind: "failed", error: result.error });
      } else {
        const result = await restoreBackup(runtime.data.ctx, text);
        setOutcome(result.ok ? { kind: "replaced", summary: result.value } : { kind: "failed", error: result.error });
      }
      // What came in is waiting to be sent: do not wait for the next trigger.
      void runtime.sync.syncNow();
    } finally {
      setWorking(false);
    }
  }

  async function undo(pointId: string): Promise<void> {
    setWorking(true);
    try {
      const result = await undoRestore(runtime.data.ctx, pointId);
      if (result.ok) {
        setOutcome({ kind: "undone" });
        void runtime.sync.syncNow();
      }
    } finally {
      setWorking(false);
    }
  }

  const number = new Intl.NumberFormat(locale);
  const fileSize = (bytes: number): string => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1000)} kB`;

  return (
    <>
      <Card>
        <div className={page["stack"]}>
          {/* The browser's own file button cannot be translated or styled: it stays hidden and this button opens it. */}
          <input ref={picker} hidden type="file" accept="application/json,.json" aria-label={t("restore.choose")} onChange={(event) => void pick(event.target.files?.[0])} />
          <ActionBar
            primary={
              <Button variant={chosen === null ? "filled" : "tonal"} onClick={() => picker.current?.click()}>
                {t("restore.choose")}
              </Button>
            }
          />
          {unreadable && (
            <p className={page["lead"]} role="alert">
              {t("restore.readFailed")}
            </p>
          )}
        </div>
      </Card>

      {chosen !== null && chosen.header === null && <ErrorState title={t("restore.failedTitle")}>{t("restore.notBackup")}</ErrorState>}

      {chosen !== null && chosen.header !== null && outcome === null && (
        <>
          <Card>
            <div className={page["stack"]}>
              <h2 className={page["heading"]}>{t("restore.fileTitle")}</h2>
              <Facts
                items={[
                  { label: t("restore.fileName"), value: chosen.name },
                  { label: t("restore.fileSize"), value: fileSize(chosen.size) },
                  { label: t("restore.fileDate"), value: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(chosen.header.exportedAt) },
                  { label: t("restore.fileRecords"), value: number.format(chosen.header.records) },
                ]}
              />
              <p className={page["lead"]}>{t("restore.checkedLater")}</p>
            </div>
          </Card>
          <Card>
            <div className={styles["options"]}>
              <div className={styles["option"]}>
                <h2 className={styles["optionTitle"]}>{t("restore.mergeTitle")}</h2>
                <p className={page["lead"]}>{t("restore.mergeBody")}</p>
                <ActionBar
                  primary={
                    <Button busy={working} onClick={() => void run("merge", chosen.text)}>
                      {working ? t("restore.working") : t("restore.merge")}
                    </Button>
                  }
                />
              </div>
              <div className={styles["option"]}>
                <h2 className={styles["optionTitle"]}>{t("restore.replaceTitle")}</h2>
                <p className={page["lead"]}>{t("restore.replaceBody")}</p>
                {confirming ? (
                  <div className={page["stack"]} role="group" aria-label={t("link.confirmTitle")}>
                    <p className={page["lead"]}>{t("restore.replaceConfirm")}</p>
                    <ActionBar
                      destructive={
                        <Button variant="danger" busy={working} onClick={() => void run("replace", chosen.text)}>
                          {working ? t("restore.working") : t("restore.replaceYes")}
                        </Button>
                      }
                      tertiary={
                        <Button variant="text" onClick={() => setConfirming(false)}>
                          {t("account.cancel")}
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <ActionBar
                    secondary={
                      <Button variant="tonal" onClick={() => setConfirming(true)}>
                        {t("restore.replace")}
                      </Button>
                    }
                  />
                )}
              </div>
            </div>
          </Card>
        </>
      )}

      {outcome !== null && <OutcomeCard outcome={outcome} working={working} onUndo={(id) => void undo(id)} />}

    </>
  );
}

function OutcomeCard({ outcome, working, onUndo }: { readonly outcome: Outcome; readonly working: boolean; readonly onUndo: (pointId: string) => void }) {
  const t = useCatalog(DATA_MESSAGES);
  if (outcome.kind === "failed") {
    return (
      <ErrorState title={t("restore.failedTitle")}>
        {t(`restore.code.${outcome.error.code}` satisfies DataKey)} {t("restore.failedKept")}
      </ErrorState>
    );
  }
  if (outcome.kind === "undone") {
    return (
      <Card>
        <p className={page["lead"]} role="status">
          {t("restore.undone")}
        </p>
      </Card>
    );
  }
  const quarantined = outcome.summary.quarantined;
  return (
    <Card>
      <div className={page["stack"]} role="status">
        <h2 className={page["heading"]}>{t("restore.doneTitle")}</h2>
        {outcome.kind === "merged" ? (
          <p className={page["lead"]}>
            {t("restore.mergeDone")} {outcome.summary.written} · {outcome.summary.stale} {t("restore.mergeStale")}
          </p>
        ) : (
          <p className={page["lead"]}>
            {t("restore.replaceDone")} {outcome.summary.restored}
          </p>
        )}
        {quarantined > 0 && (
          <p className={page["lead"]}>
            {quarantined} {t("restore.quarantined")} · <Link to="/settings">{t("restore.seeQuarantine")}</Link>
          </p>
        )}
        {outcome.kind === "replaced" && (
          <ActionBar
            secondary={
              <Button variant="tonal" busy={working} onClick={() => onUndo(outcome.summary.restorePoint.id)}>
                {t("restore.undo")}
              </Button>
            }
          />
        )}
      </div>
    </Card>
  );
}
