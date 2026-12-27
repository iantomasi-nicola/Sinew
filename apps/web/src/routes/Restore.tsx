import { BACKUP_FORMAT, FULL_BACKUP_FORMAT, importBackup, inspectBackup, previewFullBackup, quarantineBackup, restoreBackup, restoreFullBackup, undoRestore, type BackupError, type BackupInspection, type FullBackupPreview, type ImagesSummary, type ImportSummary, type RestoreSummary } from "@sinew/data";
import { ActionBar, Button, Card, Disclosure, ErrorState, Facts, List, ListItem, PageHeader } from "@sinew/ui";
import { useRef, useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../components/BackLink";
import { useCollectionLabel } from "../features/history/collection-label";
import { createImageStore } from "../features/foods/photo/backup-port";
import { sharedPhotoLocal } from "../features/foods/photo/browser";
import { PhotoScope, usePhotoService } from "../features/foods/photo/PhotoScope";
import { readFileText } from "../net/file-limits";
import { z } from "zod";
import { RESTORE_OPTIONS } from "../data/assistant-backup";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES, type DataKey } from "../i18n/data-messages";
import { useLocale, useT } from "../i18n/LocaleProvider";
import styles from "./Account.module.css";
import page from "./Page.module.css";
import { dateTimeFormat, numberFormat } from "../i18n/intl";

/** Just enough of the file to show what it holds before anything is imported; the data layer checks the rest, row by row. */
const HeaderSchema = z.object({ format: z.literal(BACKUP_FORMAT), exportedAt: z.number().int().nonnegative(), records: z.array(z.unknown()) });

interface Chosen {
  readonly name: string;
  readonly size: number;
  readonly text: string;
  /** `null` when the file is not a Sinew backup at all. */
  readonly header: { readonly exportedAt: number; readonly records: number } | null;
  /** What reading the file would do here, checked row by row without writing anything. */
  readonly inspection: BackupInspection | null;
  /** Set for a full backup: the checked file with its pictures, not yet applied. */
  readonly full: FullBackupPreview | null;
}

type Outcome =
  | { readonly kind: "merged"; readonly summary: ImportSummary; readonly images: ImagesSummary | null }
  | { readonly kind: "replaced"; readonly summary: RestoreSummary; readonly images: ImagesSummary | null }
  | { readonly kind: "undone" }
  | { readonly kind: "failed"; readonly error: { readonly code: BackupError["code"] } };

/** Cheap look at the first characters of a file: is it a full backup (which gets the thorough check) or not? */
const isFullBackup = (text: string): boolean => text.slice(0, 200).includes(`"${FULL_BACKUP_FORMAT}"`);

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
      <WithRuntime>{(runtime) => <PhotoScope runtime={runtime}><RestoreBody runtime={runtime} /></PhotoScope>}</WithRuntime>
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
  const photos = usePhotoService();

  async function pick(file: File | undefined): Promise<void> {
    setOutcome(null);
    setConfirming(false);
    setUnreadable(false);
    setChosen(null);
    if (file === undefined) return;
    try {
      const text = await readFileText(file);
      if (isFullBackup(text)) {
        // The thorough check runs now, before anything is offered: a refused file is noted in the quarantine and nothing else changes.
        const checked = await previewFullBackup(runtime.data.ctx, text);
        if (!checked.ok) setOutcome({ kind: "failed", error: checked.error });
        else {
          // The embedded archive passed its checks a moment ago, so this only reads it again, against what is here.
          const inspected = await inspectBackup(runtime.data.ctx, checked.value.archiveText);
          if (inspected.ok) setChosen({ name: file.name, size: file.size, text, header: { exportedAt: checked.value.exportedAt, records: checked.value.records }, inspection: inspected.value, full: checked.value });
          else setOutcome({ kind: "failed", error: inspected.error });
        }
        return;
      }
      const header = readHeader(text);
      if (header === null) {
        setChosen({ name: file.name, size: file.size, text, header: null, inspection: null, full: null });
        return;
      }
      // Looked at before anything is offered: a file that cannot be trusted is refused here, with the reason, and nothing changes.
      const inspected = await inspectBackup(runtime.data.ctx, text);
      if (inspected.ok) setChosen({ name: file.name, size: file.size, text, header, inspection: inspected.value, full: null });
      else setOutcome({ kind: "failed", error: await quarantineBackup(runtime.data.ctx, text, inspected.error) });
    } catch {
      setUnreadable(true);
    }
  }

  async function run(mode: "merge" | "replace", text: string, full: FullBackupPreview | null): Promise<void> {
    setWorking(true);
    setConfirming(false);
    try {
      if (full !== null) {
        const result = await restoreFullBackup(runtime.data.ctx, full, createImageStore(sharedPhotoLocal(), photos), mode, RESTORE_OPTIONS);
        if (!result.ok) setOutcome({ kind: "failed", error: result.error });
        else if (result.value.mode === "merge") setOutcome({ kind: "merged", summary: result.value.records, images: result.value.images });
        else setOutcome({ kind: "replaced", summary: result.value.records, images: result.value.images });
      } else if (mode === "merge") {
        const result = await importBackup(runtime.data.ctx, text, RESTORE_OPTIONS);
        setOutcome(result.ok ? { kind: "merged", summary: result.value, images: null } : { kind: "failed", error: result.error });
      } else {
        const result = await restoreBackup(runtime.data.ctx, text, RESTORE_OPTIONS);
        setOutcome(result.ok ? { kind: "replaced", summary: result.value, images: null } : { kind: "failed", error: result.error });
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

  const number = numberFormat(locale);
  const fileSize = (bytes: number): string => `${numberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1000)} kB`;

  return (
    <>
      <div className={page["stack"]}>
        {/* The browser's own file button cannot be translated or styled: it stays hidden and this button opens it. */}
        <input ref={picker} hidden type="file" accept="application/json,.json,application/gzip,.gz" aria-label={t("restore.choose")} onChange={(event) => void pick(event.target.files?.[0])} />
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
                  { label: t("restore.fileDate"), value: dateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(chosen.header.exportedAt) },
                  { label: t("restore.fileRecords"), value: number.format(chosen.header.records) },
                  ...(chosen.inspection === null ? [] : inspectionFacts(chosen.inspection, t, number)),
                  ...(chosen.full === null
                    ? []
                    : [
                        { label: t("restore.fileImages"), value: `${number.format(chosen.full.images.length)} · ${fileSize(chosen.full.imageBytes)}` },
                        ...(chosen.full.refused.length > 0 ? [{ label: t("restore.fileImagesRefused"), value: number.format(chosen.full.refused.length) }] : []),
                      ]),
                ]}
              />
              {chosen.full !== null && <p className={page["lead"]}>{t("restore.fullNote")}</p>}
              {chosen.inspection !== null && <InspectionView inspection={chosen.inspection} />}
            </div>
          </Card>
          <Card>
            <div className={styles["options"]}>
              <div className={styles["option"]}>
                <h2 className={styles["optionTitle"]}>{t("restore.mergeTitle")}</h2>
                <p className={page["lead"]}>{t("restore.mergeBody")}</p>
                <ActionBar
                  primary={
                    <Button busy={working} onClick={() => void run("merge", chosen.text, chosen.full)}>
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
                        <Button variant="danger" busy={working} onClick={() => void run("replace", chosen.text, chosen.full)}>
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

/** The numbers of what the file would do here, as rows of the file's own facts (one list, one rhythm). */
function inspectionFacts(inspection: BackupInspection, t: (key: DataKey) => string, number: Intl.NumberFormat): readonly { readonly label: string; readonly value: string }[] {
  return [
    { label: t("restore.inspectAdded"), value: number.format(inspection.added) },
    { label: t("restore.inspectReplaced"), value: number.format(inspection.replaced) },
    { label: t("restore.inspectKept"), value: number.format(inspection.kept) },
    ...(inspection.invalid.count > 0 ? [{ label: t("restore.inspectInvalid"), value: number.format(inspection.invalid.count) }] : []),
  ];
}

/** What the file would change here, explained and itemised: the note, then the collections and the refused rows, closed. */
function InspectionView({ inspection }: { readonly inspection: BackupInspection }) {
  const t = useCatalog(DATA_MESSAGES);
  const { locale } = useLocale();
  const collectionLabel = useCollectionLabel();
  const number = numberFormat(locale);
  const names = Object.keys(inspection.collections).sort();
  return (
    <>
      <p className={page["lead"]}>{t("restore.inspectNote")}</p>
      <Disclosure title={`${t("restore.inspectCollections")} (${names.length})`}>
        <List>
          {names.map((name) => {
            const counts = inspection.collections[name];
            return <ListItem key={name} title={collectionLabel(name)} value={number.format(counts?.live ?? 0)} valueNote={counts !== undefined && counts.deleted > 0 ? `${number.format(counts.deleted)} ${t("restore.inspectDeleted")}` : undefined} />;
          })}
        </List>
      </Disclosure>
      {inspection.invalid.count > 0 && (
        <Disclosure title={`${t("restore.inspectInvalidTitle")} (${inspection.invalid.count})`}>
          <List>
            {inspection.invalid.samples.map((sample) => (
              <ListItem key={sample} title={sample} />
            ))}
          </List>
        </Disclosure>
      )}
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
        {outcome.images !== null && (
          <p className={page["lead"]}>
            {t("restore.imagesDone")} {outcome.images.added} · {outcome.images.kept} {t("restore.imagesKept")}
            {outcome.images.refused > 0 ? ` · ${outcome.images.refused} ${t("restore.imagesRefused")}` : ""}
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
