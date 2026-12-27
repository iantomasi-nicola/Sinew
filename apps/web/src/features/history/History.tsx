import { changedFields, recordLabel } from "@sinew/domain";
import { COLLECTION_NAME_PATTERN, differences, hlcWall, listHistories, MAX_HISTORY_VERSIONS, readHistory, restoreVersion, type HistoryData, type RecordHistory } from "@sinew/data";
import { Button, buttonClassName, Card, Disclosure, EmptyState, List, ListItem, PageHeader, Skeleton } from "@sinew/ui";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { z } from "zod";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import { useCollectionLabel } from "./collection-label";
import styles from "./History.module.css";
import { fieldLabel, HISTORY_MESSAGES, type HistoryKey } from "./messages";

/** Records shown in the list: a long use can leave thousands; the list is for finding the one just changed. */
const LIST_LIMIT = 100;

const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{([a-z]+)\}/g, (whole, name: string) => String(values[name] ?? whole));

const RouteParams = z.object({ collection: z.string().regex(COLLECTION_NAME_PATTERN), id: z.uuid() });

/** `/settings/history` — the records that have saved versions. */
export function HistoryList() {
  const t = useCatalog(HISTORY_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{t("hist.back")}</BackLink>} title={t("hist.title")} subtitle={fill(t("hist.intro"), { n: MAX_HISTORY_VERSIONS })} />
      <WithRuntime>{(runtime) => <ListBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

interface Row {
  readonly history: HistoryData;
  readonly label: string | null;
  readonly deleted: boolean;
}

function ListBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(HISTORY_MESSAGES);
  const collectionLabel = useCollectionLabel();
  const { locale } = useLocale();
  const [rows, setRows] = useState<readonly Row[] | null>(null);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const all = await listHistories(runtime.data.store);
      const shown = await Promise.all(
        all.slice(0, LIST_LIMIT).map(async (history): Promise<Row> => {
          const current = await runtime.data.store.get({ collection: history.collection, id: history.recordId });
          return { history, deleted: current?.deleted === true, label: recordLabel(current?.deleted === false ? current.data : history.versions[0]?.data) };
        }),
      );
      if (live) {
        setTotal(all.length);
        setRows(shown);
      }
    })();
    return () => {
      live = false;
    };
  }, [runtime]);

  if (rows === null) return <Skeleton />;
  if (rows.length === 0) return <EmptyState title={t("hist.emptyTitle")}>{t("hist.emptyBody")}</EmptyState>;
  return (
    <div className={styles["stack"]}>
      <List>
        {rows.map(({ history, label, deleted }) => {
          const count = history.versions.length;
          const when = dateTimeFormat(locale, { dateStyle: "medium" }).format(history.versions[0]?.savedAt ?? 0);
          const facts = [collectionLabel(history.collection), count === 1 ? t("hist.version1") : fill(t("hist.versions"), { n: count }), ...(deleted ? [t("hist.deleted")] : [])];
          return (
            <ListItem
              key={`${history.collection}/${history.recordId}`}
              title={
                <Link className={styles["link"] ?? ""} to={`/settings/history/${history.collection}/${history.recordId}`}>
                  {label ?? fill(t("hist.unnamed"), { id: history.recordId.slice(0, 8) })}
                </Link>
              }
              description={facts.join(" · ")}
              value={when}
            />
          );
        })}
      </List>
      {total > rows.length && <p className={styles["lead"]}>{fill(t("hist.moreList"), { n: rows.length })}</p>}
      <p className={styles["lead"]}>{t("hist.deviceOnly")}</p>
    </div>
  );
}

/** `/settings/history/:collection/:id` — the saved versions of one record, each restorable. */
export function HistoryDetail() {
  const t = useCatalog(HISTORY_MESSAGES);
  const params = RouteParams.safeParse(useParams());
  return (
    <>
      <PageHeader back={<BackLink to="/settings/history">{t("hist.backList")}</BackLink>} title={t("hist.title")} />
      {params.success ? <WithRuntime>{(runtime) => <DetailBody runtime={runtime} collection={params.data.collection} id={params.data.id} />}</WithRuntime> : <Missing />}
    </>
  );
}

function Missing() {
  const t = useCatalog(HISTORY_MESSAGES);
  return (
    <EmptyState title={t("hist.notFoundTitle")} action={
        <Link className={buttonClassName("tonal")} to="/settings/history">
          {t("hist.openList")}
        </Link>
      }>
      {t("hist.notFoundBody")}
    </EmptyState>
  );
}

function DetailBody({ runtime, collection, id }: { readonly runtime: AppRuntime; readonly collection: string; readonly id: string }) {
  const t = useCatalog(HISTORY_MESSAGES);
  const collectionLabel = useCollectionLabel();
  const { locale } = useLocale();
  const [history, setHistory] = useState<RecordHistory | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<HistoryKey | null>(null);

  const load = useCallback(async (): Promise<void> => {
    setHistory((await readHistory(runtime.data.store, { collection, id })) ?? null);
  }, [runtime, collection, id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function restore(hlc: string): Promise<void> {
    setBusy(hlc);
    setNotice(null);
    try {
      const result = await restoreVersion(runtime.data.ctx, { collection, id }, hlc);
      setNotice(result.ok ? "hist.restored" : result.error.code === "storage-full" ? "hist.restoreFull" : "hist.restoreFailed");
      if (result.ok) void runtime.sync.syncNow();
      await load();
    } finally {
      setBusy(null);
    }
  }

  if (history === undefined) return <Skeleton />;
  if (history === null) return <Missing />;
  const current = history.current;
  const live = current !== undefined && !current.deleted;
  const format = dateTimeFormat(locale, { dateStyle: "medium", timeStyle: "medium" });
  const label = recordLabel(live ? current.data : history.versions[0]?.data);
  return (
    <div className={styles["stack"]}>
      <Card>
        <div className={styles["stack"]}>
          <h2 className={styles["heading"]}>{collectionLabel(collection)}</h2>
          <p className={styles["name"]}>{label ?? fill(t("hist.unnamed"), { id: id.slice(0, 8) })}</p>
          <p className={styles["lead"]}>{live ? t("hist.currentLive") : t("hist.currentDeleted")}</p>
        </div>
      </Card>
      {notice !== null && (
        <p className={styles["lead"]} role="status">
          {t(notice)}
        </p>
      )}
      <h2 className={styles["heading"]}>{t("hist.versionsTitle")}</h2>
      <List>
        {history.versions.map((version) => {
          const fields = live ? changedFields(version.data, current.data) : [];
          const description = !live ? undefined : fields.length === 0 ? t("hist.sameAsNow") : fill(t("hist.differs"), { fields: fields.map((f) => fieldLabel(t, f)).join(", ") });
          return (
            <ListItem
              key={version.hlc}
              title={fill(t("hist.versionOf"), { date: format.format(hlcWall(version.hlc)) })}
              description={description}
              action={
                live && fields.length === 0 ? undefined : (
                  <Button variant="tonal" busy={busy === version.hlc} onClick={() => void restore(version.hlc)}>
                    {t("hist.restore")}
                  </Button>
                )
              }
            >
              {live && fields.length > 0 && (
                <Disclosure title={t("hist.whatChanged")} meta={String(fields.length)}>
                  <List>
                    {differences(current.data, version.data).map((d) => (
                      <ListItem key={d.field} title={fieldLabel(t, d.field)} description={fill(t("hist.valueLine"), { now: d.mine ?? t("hist.none"), then: d.engine ?? t("hist.none") })} />
                    ))}
                  </List>
                </Disclosure>
              )}
            </ListItem>
          );
        })}
      </List>
    </div>
  );
}
