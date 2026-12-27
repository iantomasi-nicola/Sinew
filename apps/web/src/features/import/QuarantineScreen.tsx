import {
  BOTH_COLLECTIONS,
  canRetryRow,
  classifyQuarantine,
  differences,
  downloadTextOf,
  fillGaps,
  ignoreQuarantineRow,
  resolveConflict,
  retryQuarantineRow,
  type ConflictChoice,
  type LegacyQuarantineConflict,
  type LegacyQuarantineItem,
  type LegacyQuarantineRow,
} from "@sinew/data";
import { ActionBar, Button, buttonClassName, ConfirmAction, Disclosure, EmptyState, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { download } from "../../components/download";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Import.module.css";
import { fill, IMPORT_MESSAGES, labelOf, type ImportKey } from "./messages";
import { areaOf, AREAS, reasonCode, type Area } from "./report";

/** Rows shown at a time inside a group: a quarantine can hold thousands. */
const PAGE = 25;

/** `/settings/import/quarantine` — what the import from the old Engine left aside, and the conflicts waiting for a decision. */
export function QuarantineScreen() {
  const t = useCatalog(IMPORT_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{t("qr.back")}</BackLink>} title={t("qr.title")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

type Note = { readonly key: ImportKey; readonly values?: Readonly<Record<string, string | number>> };

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const ctx = runtime.data.ctx;
  const [items, setItems] = useState<readonly LegacyQuarantineItem[] | null>(null);
  const [mine, setMine] = useState<ReadonlyMap<string, unknown>>(new Map());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const held = (await ctx.store.listQuarantine()).map(classifyQuarantine).filter((i): i is LegacyQuarantineItem => i !== null);
    const current = new Map<string, unknown>();
    for (const item of held) {
      if (item.kind !== "conflict") continue;
      const record = await ctx.store.get({ collection: item.conflict.collection, id: item.conflict.id });
      current.set(item.entry.id, record === undefined || record.deleted ? null : record.data);
    }
    setMine(current);
    setItems(held);
  }, [ctx]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Runs one change, then reloads the list; what changed is told in the status line. */
  async function run(done: Note, work: () => Promise<{ readonly ok: boolean }>): Promise<void> {
    setBusy(true);
    try {
      const result = await work();
      setNote(result.ok ? done : { key: "qr.failed" });
      if (result.ok) void runtime.sync.syncNow();
    } catch {
      setNote({ key: "qr.failed" });
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  if (items === null) return null;
  const conflicts = items.filter((i): i is LegacyQuarantineConflict => i.kind === "conflict");
  const rows = items.filter((i): i is LegacyQuarantineRow => i.kind === "row");

  return (
    <div className={styles["stack"]}>
      <p className={styles["lead"]}>{t("qr.lead")}</p>
      {note !== null && (
        <p className={`${styles["lead"]} ${styles["status"]}`} role="status">
          {fill(t(note.key), note.values ?? {})}
        </p>
      )}
      {items.length === 0 && (
        <EmptyState
          title={t("qr.empty")}
          action={
            <Link className={buttonClassName("tonal")} to="/import">
              {t("qr.importAgain")}
            </Link>
          }
        >
          {t("qr.emptyBody")}
        </EmptyState>
      )}
      {conflicts.length > 0 && (
        <Section title={t("qr.conflicts")} description={t("qr.conflictsBody")}>
          <List label={t("qr.conflicts")}>
            {conflicts.map((c) => (
              <ConflictRow key={c.entry.id} item={c} current={mine.get(c.entry.id) ?? null} busy={busy} onChoose={(choice) => run({ key: choice === "mine" ? "qr.kept" : choice === "engine" ? "qr.taken" : choice === "fill" ? "qr.filled" : "qr.both" }, () => resolveConflict(ctx, c, choice))} />
            ))}
          </List>
        </Section>
      )}
      {rows.length > 0 && <RowGroups rows={rows} busy={busy} onRetry={async (row) => {
        setBusy(true);
        try {
          const done = await retryQuarantineRow(ctx, row);
          if (!done.ok) setNote({ key: "qr.failed" });
          else if (done.value.outcome === "imported") {
            setNote({ key: "qr.retried" });
            void runtime.sync.syncNow();
          } else setNote({ key: "qr.stillWaiting", values: { reason: done.value.reason } });
        } catch {
          setNote({ key: "qr.failed" });
        } finally {
          setBusy(false);
          await refresh();
        }
      }} onIgnore={(list) => run({ key: "qr.ignored", values: { count: list.length } }, async () => {
        for (const row of list) {
          const done = await ignoreQuarantineRow(ctx, row);
          if (!done.ok) return done;
        }
        return { ok: true };
      })} />}
    </div>
  );
}

function ConflictRow({ item, current, busy, onChoose }: { readonly item: LegacyQuarantineConflict; readonly current: unknown; readonly busy: boolean; readonly onChoose: (choice: ConflictChoice) => void }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const c = item.conflict;
  const incomingName = typeof c.incoming === "object" && c.incoming !== null && !Array.isArray(c.incoming) ? (c.incoming as Record<string, unknown>)["name"] : undefined;
  const diffs = useMemo(() => differences(current as Parameters<typeof differences>[0], c.incoming), [current, c.incoming]);
  const collection = labelOf(t, "col", c.collection);
  const title = typeof incomingName === "string" ? incomingName : collection;
  const why = t(c.reason === "deleted-in-sinew" ? "qr.reason.deleted" : "qr.reason.edited");
  return (
    <ListItem title={title} description={title === collection ? why : `${collection} · ${why}`}>
      <Disclosure title={t("qr.differences")} meta={String(diffs.length)}>
        <List label={t("qr.differences")}>
          {diffs.map((d) => (
            <ListItem key={d.field} title={d.field} description={fill(t("qr.diffLine"), { mine: d.mine ?? t("qr.none"), engine: d.engine ?? t("qr.none") })} />
          ))}
        </List>
      </Disclosure>
      <ActionBar
        label={t("qr.decide")}
        secondary={
          <>
            <Button variant="tonal" disabled={busy} onClick={() => onChoose("mine")}>
              {t("qr.keepMine")}
            </Button>
            <Button variant="tonal" disabled={busy} onClick={() => onChoose("engine")}>
              {t("qr.takeEngine")}
            </Button>
            {fillGaps(current as Parameters<typeof fillGaps>[0], c.incoming) !== null && (
              <Button variant="tonal" disabled={busy} onClick={() => onChoose("fill")}>
                {t("qr.fill")}
              </Button>
            )}
            {BOTH_COLLECTIONS.includes(c.collection) && (
              <Button variant="tonal" disabled={busy} onClick={() => onChoose("both")}>
                {t("qr.keepBoth")}
              </Button>
            )}
          </>
        }
        tertiary={
          <Button variant="text" onClick={() => download(downloadTextOf(item), `sinew-conflict-${c.collection}.json`)}>
            {t("qr.download")}
          </Button>
        }
      />
    </ListItem>
  );
}

interface Group {
  readonly area: Area;
  readonly code: string;
  readonly rows: readonly LegacyQuarantineRow[];
}

function RowGroups({ rows, busy, onIgnore, onRetry }: { readonly rows: readonly LegacyQuarantineRow[]; readonly busy: boolean; readonly onIgnore: (rows: readonly LegacyQuarantineRow[]) => void; readonly onRetry: (row: LegacyQuarantineRow) => void }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    for (const row of rows) {
      const area = areaOf(row.path);
      const code = reasonCode(row.reason);
      const key = `${area}\u0000${code}`;
      const found = map.get(key);
      map.set(key, { area, code, rows: found === undefined ? [row] : [...found.rows, row] });
    }
    return [...map.values()];
  }, [rows]);
  return (
    <>
      {AREAS.filter((a) => groups.some((g) => g.area === a)).map((area) => (
        <Section key={area} title={labelOf(t, "area", area)}>
          <List label={labelOf(t, "area", area)}>
            {groups
              .filter((g) => g.area === area)
              .map((g) => (
                <GroupRow key={g.code} group={g} busy={busy} onIgnore={onIgnore} onRetry={onRetry} />
              ))}
          </List>
        </Section>
      ))}
    </>
  );
}

function GroupRow({ group, busy, onIgnore, onRetry }: { readonly group: Group; readonly busy: boolean; readonly onIgnore: (rows: readonly LegacyQuarantineRow[]) => void; readonly onRetry: (row: LegacyQuarantineRow) => void }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const [shown, setShown] = useState(PAGE);
  const label = labelOf(t, "reason", group.code);
  return (
    <ListItem title={label} description={fill(t("preview.actionLabel"), { action: labelOf(t, "action", group.code) })}>
      <ActionBar
        compact
        label={label}
        secondary={
          <Link className={buttonClassName("tonal")} to="/import">
            {t("qr.retry")}
          </Link>
        }
        destructive={
          <ConfirmAction
            label={t("qr.ignoreAll")}
            prompt={fill(t("qr.ignoreAllPrompt"), { count: group.rows.length })}
            confirmLabel={t("qr.ignore")}
            cancelLabel={t("qr.cancel")}
            disabled={busy}
            onConfirm={() => onIgnore(group.rows)}
          />
        }
      />
      <Disclosure title={t("qr.rows")} meta={String(group.rows.length)}>
        <List label={label}>
          {group.rows.slice(0, shown).map((row) => (
            <ListItem key={row.entry.id} title={<span className={styles["path"]}>{row.path}</span>} description={row.reason}>
              <ActionBar
                label={row.path}
                secondary={
                  <>
                    {canRetryRow(row) && (
                      <Button variant="tonal" disabled={busy} onClick={() => onRetry(row)}>
                        {t("qr.retryRow")}
                      </Button>
                    )}
                    <Button variant="tonal" onClick={() => download(downloadTextOf(row), `sinew-quarantine-${row.entry.id.slice(0, 8)}.json`)}>
                      {t("qr.download")}
                    </Button>
                  </>
                }
                tertiary={
                  <Button variant="text" disabled={busy} onClick={() => onIgnore([row])}>
                    {t("qr.ignore")}
                  </Button>
                }
              />
            </ListItem>
          ))}
        </List>
        {shown < group.rows.length && (
          <Button variant="text" onClick={() => setShown(shown + PAGE)}>
            {fill(t("qr.more"), { count: group.rows.length - shown })}
          </Button>
        )}
      </Disclosure>
    </ListItem>
  );
}
