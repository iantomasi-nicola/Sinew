import { exportTables, toCsv, type ExportResult, type ExportTable } from "@sinew/data";
import { ActionBar, Button, Disclosure, EmptyState, ErrorState, List, ListItem, PageHeader, SegmentedControl, Skeleton, Switch } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackLink } from "../../components/BackLink";
import { download } from "../../components/download";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import styles from "../history/History.module.css";
import { EXPORT_MESSAGES } from "./export-messages";

type Format = "it" | "intl";

const fill = (text: string, values: Readonly<Record<string, string | number>>): string => text.replace(/\{([a-z]+)\}/g, (whole, name: string) => String(values[name] ?? whole));

/** The name of a table for the person: the stable identifier with spaces (the file keeps the identifier). */
const tableLabel = (name: string): string => name.replaceAll("_", " ");

/** `/settings/export` — the data as one CSV file per table, with a preview before anything is saved. */
export function ExportTables() {
  const t = useCatalog(EXPORT_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{t("xt.back")}</BackLink>} title={t("xt.title")} subtitle={t("xt.intro")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(EXPORT_MESSAGES);
  const { locale } = useLocale();
  const [format, setFormat] = useState<Format>(locale === "it" ? "it" : "intl");
  const [ids, setIds] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  const prepare = useCallback(async (): Promise<void> => {
    setFailed(false);
    setResult(null);
    try {
      const records = await runtime.data.store.allRecords();
      // Headers are the stable column keys: the same in every release, so a spreadsheet formula keeps working.
      setResult(exportTables(records, { header: (_table, column) => column, includeIds: ids }));
    } catch {
      setFailed(true);
    }
  }, [runtime, ids]);

  useEffect(() => {
    void prepare();
  }, [prepare, attempt]);

  const shown = useMemo(() => (result === null ? [] : result.tables.filter((table) => table.rows.length > 0)), [result]);
  const stamp = new Date(runtime.data.ctx.now()).toISOString().slice(0, 10);
  const csvOptions = { delimiter: format === "it" ? (";" as const) : ("," as const), decimal: format === "it" ? ("," as const) : ("." as const), bom: true };

  function save(table: ExportTable): void {
    download(toCsv(table, csvOptions), `sinew-${table.name}-${stamp}.csv`, "text/csv;charset=utf-8");
  }

  function saveAll(): void {
    for (const table of shown) save(table);
    setDone(shown.length);
  }

  if (failed) {
    return (
      <ErrorState title={t("xt.failed")}>
        <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>
          {t("xt.retry")}
        </Button>
      </ErrorState>
    );
  }
  if (result === null) return <Skeleton />;

  return (
    <div className={styles["stack"]}>
      <p className={styles["lead"]}>{t("xt.noSecrets")}</p>
      <SegmentedControl<Format>
        label={t("xt.format")}
        value={format}
        onChange={setFormat}
        options={[
          { value: "it", label: t("xt.formatIt") },
          { value: "intl", label: t("xt.formatIntl") },
        ]}
      />
      <p className={styles["lead"]}>{t(format === "it" ? "xt.formatItHint" : "xt.formatIntlHint")}</p>
      <Switch checked={ids} onChange={setIds}>
        {t("xt.ids")}
      </Switch>
      <p className={styles["lead"]}>{t("xt.idsHint")}</p>
      {shown.length === 0 ? (
        <EmptyState title={t("xt.emptyTitle")}>{t("xt.emptyBody")}</EmptyState>
      ) : (
        <>
          <h2 className={styles["heading"]}>{t("xt.tables")}</h2>
          <List>
            {shown.map((table) => (
              <ListItem
                key={table.name}
                title={tableLabel(table.name)}
                description={`${table.rows.length === 1 ? t("xt.row1") : fill(t("xt.rows"), { n: table.rows.length })} · ${fill(t("xt.columns"), { n: table.columns.length })}`}
                action={
                  <Button variant="tonal" aria-label={fill(t("xt.downloadName"), { name: tableLabel(table.name) })} onClick={() => save(table)}>
                    {t("xt.download")}
                  </Button>
                }
              />
            ))}
          </List>
          <ActionBar primary={<Button onClick={saveAll}>{fill(t("xt.downloadAll"), { n: shown.length })}</Button>} />
          <p className={styles["lead"]} role="status">
            {done === null ? "" : fill(t("xt.downloaded"), { n: done })}
          </p>
        </>
      )}
      {result.skipped.length > 0 && (
        <Disclosure title={fill(t("xt.skippedTitle"), { n: result.skipped.length })}>
          <p className={styles["lead"]}>{t("xt.skippedBody")}</p>
          <List>
            {result.skipped.slice(0, 50).map((s) => (
              <ListItem key={`${s.collection}/${s.id}`} title={s.collection.replaceAll("_", " ")} description={s.reason} />
            ))}
          </List>
        </Disclosure>
      )}
    </div>
  );
}
