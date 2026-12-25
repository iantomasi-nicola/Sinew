import { addDays, hasGroupAnswer, planDomsMove, planDomsRestore, SORENESS_GROUPS, sorenessHistory, sorenessSummary, soreGroups, type SorenessDay, type SorenessGroup, type SorenessLevel } from "@sinew/domain";
import { Button, Callout, Card, DayStrip, Disclosure, ErrorState, PageHeader, Skeleton, Snackbar, VisuallyHidden } from "@sinew/ui";
import { useMemo, useState } from "react";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatShortDay } from "../checkin/format";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { saveBackup } from "../../data/backup-actions";
import { saveSoreness } from "./actions";
import { useSoreness, useWellnessDays } from "./data";
import { moveDoms, restoreDoms } from "./migration";
import styles from "./Lifestyle.module.css";
import { LIFESTYLE_MESSAGES, type LifestyleKey } from "./messages";
import { LifestyleTabs } from "./Tabs";
import { useDay } from "./useDay";

const HISTORY_DAYS = 14;
const levelOf = (day: SorenessDay | undefined, group: SorenessGroup): 0 | SorenessLevel => day?.groups[group] ?? 0;
/** Tapping a group goes none → light → moderate → strong → none. */
const nextLevel = (level: 0 | SorenessLevel): 0 | SorenessLevel => (level === 3 ? 0 : ((level + 1) as SorenessLevel));

/** `/progress/soreness` — muscle soreness by group for a day (one tap per group), and the last two weeks at a glance. */
export function Soreness() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: () => Promise<void>;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(LIFESTYLE_MESSAGES);
  const { locale } = useLocale();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const { today, day, setDay } = useDay(runtime);
  const state = useSoreness(runtime);
  const wellness = useWellnessDays(runtime);
  const [notice, setNotice] = useState<Notice | null>(null);
  const ctx = runtime.data.ctx;
  const days = state.status === "ready" ? state.days : null;
  const stored = days?.get(day);
  /** The day's answer BY GROUP: a day that holds only the old overall value is not an answer (nothing is «not sore» there). */
  const record = hasGroupAnswer(stored) ? stored : undefined;
  const yesterday = hasGroupAnswer(days?.get(addDays(day, -1))) ? days?.get(addDays(day, -1)) : undefined;

  const all = useMemo(() => (days === null ? [] : [...days.values()]), [days]);
  const from = addDays(today, -(HISTORY_DAYS - 1));
  const summary = useMemo(() => sorenessSummary(all, today, HISTORY_DAYS), [all, today]);
  const history = useMemo(() => SORENESS_GROUPS.map((g) => ({ group: g, cells: sorenessHistory(all, g, from, today) })), [all, from, today]);
  const columns = history[0]?.cells ?? [];

  const toMove = useMemo(() => (wellness.status === "ready" && days !== null ? planDomsMove([...wellness.days.values()], all) : null), [wellness, days, all]);
  const kept = useMemo(() => (wellness.status === "ready" && days !== null ? planDomsRestore([...wellness.days.values()], all) : null), [wellness, days, all]);
  const [migrating, setMigrating] = useState(false);

  /** The copy first: if it cannot be saved nothing is moved. */
  const move = async (): Promise<void> => {
    setMigrating(true);
    try {
      await saveBackup(runtime);
      const done = await moveDoms(ctx);
      setNotice(done.ok ? { text: fill(t(done.value.moved === 1 ? "sr.mig.done.one" : "sr.mig.done"), { count: done.value.moved }) } : { text: t("sr.mig.failed"), error: true });
    } catch {
      setNotice({ text: t("sr.mig.failed"), error: true });
    } finally {
      setMigrating(false);
    }
  };
  const moveBack = async (): Promise<void> => {
    const done = await restoreDoms(ctx);
    setNotice(done.ok ? { text: fill(t(done.value.moved === 1 ? "sr.mig.backDone.one" : "sr.mig.backDone"), { count: done.value.moved }) } : { text: t("ls.failedWrite"), error: true });
  };

  const failed = (): void => setNotice({ text: t("ls.failedWrite"), error: true });
  const write = async (groups: SorenessDay["groups"] | null, text: string): Promise<void> => {
    const before = record === undefined ? null : record.groups;
    const done = await saveSoreness(ctx, day, groups);
    if (!done.ok) return failed();
    setNotice({
      text,
      undo: async () => {
        const back = await saveSoreness(ctx, day, before);
        if (back.ok) setNotice({ text: t("ls.undone") });
        else failed();
      },
    });
  };

  if (state.status === "failed") return <ErrorState retry title={t("ls.failed")}>{t("ls.failedBody")}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;

  const groupName = (g: SorenessGroup): string => t(`sr.group.${g}` as LifestyleKey);
  const levelName = (l: 0 | SorenessLevel): string => t(`sr.level.${l}` as LifestyleKey);
  const tap = (g: SorenessGroup): void => {
    const level = nextLevel(levelOf(record, g));
    const groups: { [K in SorenessGroup]?: SorenessLevel } = { ...(record?.groups ?? {}) };
    if (level === 0) delete groups[g];
    else groups[g] = level;
    void write(groups, `${groupName(g)}: ${levelName(level)}.`);
  };

  const sore = record === undefined ? 0 : soreGroups(record).length;
  const overallNote = stored?.overall === undefined ? null : fill(t(record === undefined ? "sr.overallOnly" : "sr.overall"), { value: stored.overall });
  const status = record === undefined ? t("sr.status.unrecorded") : sore === 0 ? t("sr.status.none") : sore === 1 ? t("sr.status.some.one") : fill(t("sr.status.some"), { count: sore });
  const yesterdaySore = yesterday !== undefined && soreGroups(yesterday).length > 0;

  return (
    <>
      <PageHeader back={<BackLink to="/progress">{t("ls.back")}</BackLink>} title={t("sr.title")} subtitle={t("sr.lead")} />
      <LifestyleTabs t={t} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          {toMove !== null && toMove.moves.length > 0 && (
            <Card>
              <div className={styles["form"]}>
                <Callout flat title={t("sr.mig.title")}>
                  {fill(t(toMove.moves.length === 1 ? "sr.mig.body.one" : "sr.mig.body"), { count: toMove.moves.length })}
                  {toMove.conflicts.length > 0 && ` ${fill(t(toMove.conflicts.length === 1 ? "sr.mig.conflict.one" : "sr.mig.conflict"), { count: toMove.conflicts.length })}`}
                </Callout>
                <div className={styles["actions"]}>
                  <Button variant="tonal" busy={migrating} onClick={() => void move()}>
                    {t("sr.mig.go")}
                  </Button>
                </div>
              </div>
            </Card>
          )}
          <DayStrip label={t("ls.day")} anchor={day} value={day} onChange={setDay} format={dayStrip} max={today} />
          <Card>
            <div className={styles["form"]}>
              <p className={styles["note"]} role="status">
                {status}
              </p>
              {overallNote !== null && <p className={styles["note"]}>{overallNote}</p>}
              <ul className={styles["groups"]} aria-label={t("sr.title")}>
                {SORENESS_GROUPS.map((g) => {
                  const level = levelOf(record, g);
                  return (
                    <li key={g}>
                      <button type="button" className={styles["group9"]} data-level={level} aria-label={fill(t("sr.cycle"), { group: groupName(g), level: levelName(level) })} onClick={() => tap(g)}>
                        <span>{groupName(g)}</span>{" "}
                        {level > 0 && (
                          <span className={styles["groupLevel"]} aria-hidden="true">
                            {levelName(level)}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className={styles["actions"]}>
                {record === undefined || sore > 0 ? (
                  <Button variant="tonal" onClick={() => void write({}, t("sr.saved"))}>
                    {t("sr.none")}
                  </Button>
                ) : null}
                {record === undefined && yesterdaySore && (
                  <Button variant="tonal" onClick={() => void write({ ...yesterday.groups }, t("sr.saved"))}>
                    {t("sr.sameAsYesterday")}
                  </Button>
                )}
                {record !== undefined && (
                  <Button variant="text" onClick={() => void write(null, t("sr.cleared"))}>
                    {t("sr.clear")}
                  </Button>
                )}
              </div>
              <p className={styles["note"]}>{t("sr.scale")}</p>
            </div>
          </Card>
        </div>
        <div className={styles["column"]}>
          <Card>
            <div className={styles["form"]}>
              <div>
                <p className={styles["feelingName"]}>{t("sr.history")}</p>
                <p className={styles["note"]}>
                  {t("sr.historyLead")} {fill(t("sr.coverage"), { recorded: summary.recordedDays, days: HISTORY_DAYS })}
                </p>
              </div>
              {summary.recordedDays === 0 ? (
                <p className={styles["note"]}>{t("sr.historyEmpty")}</p>
              ) : (
                <div className={styles["tableWrap"]}>
                  <table className={styles["grid"]} aria-label={fill(t("sr.grid.label"), { days: HISTORY_DAYS })}>
                    <thead>
                      <tr>
                        <th scope="col">
                          <VisuallyHidden>{t("sr.groupCol")}</VisuallyHidden>
                        </th>
                        {columns.map((c, index) => (
                          <th key={c.day} scope="col" title={formatShortDay(c.day, locale)}>
                            {/* Every seventh day is numbered: all fourteen would not fit a phone. The others are still named for screen readers. */}
                            <span aria-hidden="true">{index % 7 === 0 || index === columns.length - 1 ? Number(c.day.slice(8)) : ""}</span>
                            <VisuallyHidden>{formatShortDay(c.day, locale)}</VisuallyHidden>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {history.map(({ group, cells }) => (
                        <tr key={group}>
                          <th scope="row">{groupName(group)}</th>
                          {cells.map((c) => (
                            <td key={c.day} data-level={c.level ?? 0} data-unrecorded={!c.recorded} title={c.level === null ? (c.recorded ? t("sr.cell.none") : t("sr.cell.unrecorded")) : levelName(c.level)}>
                              {c.level ?? ""}
                              <VisuallyHidden>{c.level === null ? (c.recorded ? t("sr.cell.none") : t("sr.cell.unrecorded")) : levelName(c.level)}</VisuallyHidden>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>
          {toMove !== null && toMove.moves.length === 0 && kept !== null && kept.moves.length > 0 && (
            <Disclosure title={t("sr.mig.kept")} meta={kept.moves.length}>
              <div className={styles["form"]}>
                <p className={styles["note"]}>{fill(t(kept.moves.length === 1 ? "sr.mig.keptBody.one" : "sr.mig.keptBody"), { count: kept.moves.length })}</p>
                <div className={styles["actions"]}>
                  <Button variant="text" onClick={() => void moveBack()}>
                    {t("sr.mig.back")}
                  </Button>
                </div>
              </div>
            </Disclosure>
          )}
          {state.unreadable > 0 && <p className={styles["note"]}>{fill(t("ls.unreadable"), { count: state.unreadable })}</p>}
        </div>
      </div>
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          {...(notice.undo === undefined ? {} : { action: <Button variant="text" onClick={() => void notice.undo?.()}>{t("ls.undo")}</Button> })}
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
