import { addDays, feelingRecap, isMonth, journalRecap, monthOf, monthRange, RECAP_FIELDS, shiftMonth, sorenessSummary, SORENESS_GROUPS, weekdayIndex, yearRecap, type Extreme, type FeelingRecap, type IsoDate, type Month, type RecapField, type SorenessGroup } from "@sinew/domain";
import { Button, Card, ErrorState, PageHeader, QuietRow, SegmentedControl, Skeleton, VisuallyHidden } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber, formatShortDay, todayIso } from "../checkin/format";
import { useJournal, useSoreness, useWellnessDays } from "./data";
import styles from "./Lifestyle.module.css";
import { LIFESTYLE_MESSAGES, type LifestyleKey } from "./messages";
import { RECAP_MESSAGES, type RecapKey } from "./recap-messages";
import { LifestyleTabs } from "./Tabs";

type View = "month" | "year";
const isField = (v: string | null): v is RecapField => (RECAP_FIELDS as readonly string[]).includes(v ?? "");

/** `/progress/recap` — a month (`?m=2026-11`) or a year (`?y=2026`) of one feeling, with the notes and the soreness of the same period. */
export function Recap() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(RECAP_MESSAGES);
  const l = useCatalog(LIFESTYLE_MESSAGES);
  const { locale } = useLocale();
  const [params, setParams] = useSearchParams();
  const today = todayIso(runtime.data.ctx.now());
  const wellness = useWellnessDays(runtime);
  const journal = useJournal(runtime);
  const soreness = useSoreness(runtime);

  // Everything is in the address: reload and Back keep the view. Anything unreadable falls back to the current month.
  const yearParam = params.get("y");
  const view: View = yearParam !== null && /^\d{4}$/.test(yearParam) ? "year" : "month";
  const thisMonth = monthOf(today);
  const rawMonth = params.get("m");
  const month: Month = isMonth(rawMonth) && rawMonth <= thisMonth ? rawMonth : thisMonth;
  const year = view === "year" ? Math.min(Number(yearParam), Number(today.slice(0, 4))) : Number(month.slice(0, 4));
  const rawField = params.get("f");
  const field: RecapField = isField(rawField) ? rawField : "mood";

  /** Back from the year view to the month: the same month of the shown year, never one that has not come yet. */
  const sameMonthOfYear: Month = `${year}-${month.slice(5)}` as Month > thisMonth ? thisMonth : (`${year}-${month.slice(5)}` as Month);
  const go = (next: { m?: Month; y?: number; f?: RecapField }): void =>
    setParams((p) => {
      const out = new URLSearchParams(p);
      if (next.y !== undefined) {
        out.set("y", String(next.y));
        out.delete("m");
      } else if (next.m !== undefined) {
        out.delete("y");
        if (next.m === thisMonth) out.delete("m");
        else out.set("m", next.m);
      }
      if (next.f !== undefined) {
        if (next.f === "mood") out.delete("f");
        else out.set("f", next.f);
      }
      return out;
    }, { replace: true });

  const monthName = useMemo(() => dateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }), [locale]);
  const monthShort = useMemo(() => dateTimeFormat(locale, { month: "short", timeZone: "UTC" }), [locale]);
  const nameOf = (m: Month): string => monthName.format(new Date(`${m}-01T00:00:00Z`));

  const entries = useMemo(() => (wellness.status === "ready" ? [...wellness.days.values()] : []), [wellness]);
  const range = view === "month" ? monthRange(month) : { from: `${year}-01-01` as IsoDate, to: `${year}-12-31` as IsoDate };
  const to = range.to < today ? range.to : today;
  const recap = useMemo(() => (view === "month" ? feelingRecap(entries, field, range.from, to) : yearRecap(entries, field, year, today).total), [entries, field, view, range.from, to, year, today]);
  const year12 = useMemo(() => (view === "year" ? yearRecap(entries, field, year, today) : null), [entries, field, view, year, today]);
  const notes = useMemo(() => (journal.status === "ready" ? journalRecap(journal.entries, range.from, to) : null), [journal, range.from, to]);
  const sore = useMemo(() => (soreness.status === "ready" ? sorenessSummary([...soreness.days.values()], to, recap.days) : null), [soreness, to, recap.days]);

  if (wellness.status === "failed" || journal.status === "failed" || soreness.status === "failed") return <ErrorState retry title={t("rc.failed")}>{t("rc.failedBody")}</ErrorState>;
  if (wellness.status === "loading" || journal.status === "loading" || soreness.status === "loading") return <Skeleton height="12rem" />;

  const fieldName = (f: RecapField): string => t(`rc.field.${f}` as RecapKey);
  const mean = (m: number | null): string => (m === null ? "–" : formatNumber(m, locale, 1, 1));
  const days = (e: Extreme): string => {
    const first = formatShortDay(e.days[0] as IsoDate, locale);
    return e.days.length === 1 ? first : e.days.length === 2 ? fill(t("rc.daysMore.one"), { first }) : fill(t("rc.daysMore.other"), { first, count: e.days.length - 1 });
  };
  const period = view === "month" ? nameOf(month) : String(year);
  const atEnd = view === "month" ? month >= thisMonth : year >= Number(today.slice(0, 4));
  const step = (by: -1 | 1): void => (view === "month" ? go({ m: shiftMonth(month, by) }) : go({ y: year + by }));
  const groupName = (g: SorenessGroup): string => l(`sr.group.${g}` as LifestyleKey);
  const soreGroups = sore === null ? [] : SORENESS_GROUPS.filter((g) => sore.soreDays[g] > 0).sort((a, b) => (sore?.soreDays[b] ?? 0) - (sore?.soreDays[a] ?? 0));

  return (
    <>
      <PageHeader back={<BackLink to="/progress">{l("ls.back")}</BackLink>} title={t("rc.title")} subtitle={t("rc.lead")} />
      <LifestyleTabs t={l} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <SegmentedControl label={t("rc.view")} layout="fill" value={view} options={[{ value: "month", label: t("rc.view.month") }, { value: "year", label: t("rc.view.year") }]} onChange={(v) => (v === "year" ? go({ y: year }) : go({ m: sameMonthOfYear }))} />
          <div className={styles["periodNav"]}>
            <Button variant="tonal" aria-label={t(`rc.prev.${view}` as RecapKey)} onClick={() => step(-1)}>
              ‹
            </Button>
            <p className={styles["periodName"]} aria-live="polite">
              {period}
            </p>
            <Button variant="tonal" aria-label={t(`rc.next.${view}` as RecapKey)} disabled={atEnd} onClick={() => step(1)}>
              ›
            </Button>
          </div>
          <SegmentedControl label={t("rc.field")} layout="fill" value={field} options={RECAP_FIELDS.map((f) => ({ value: f, label: fieldName(f) }))} onChange={(f) => go({ f })} />
          <Card>
            <div className={styles["form"]}>
              <div>
                <p className={styles["hint"]}>{t("rc.mean")}</p>
                <p className={styles["figure"]}>{recap.mean === null ? t("rc.meanNone") : mean(recap.mean)}</p>
                <p className={styles["note"]}>{fill(t("rc.coverage"), { recorded: recap.recordedDays, days: recap.days })}</p>
              </div>
              {recap.highest !== null && recap.lowest !== null &&
                (recap.highest.value === recap.lowest.value ? (
                  <p className={styles["note"]}>{fill(t("rc.allSame"), { value: recap.highest.value })}</p>
                ) : (
                  <ul className={styles["facts"]}>
                    <li>{fill(t("rc.highest"), { value: recap.highest.value, days: days(recap.highest) })}</li>
                    <li>{fill(t("rc.lowest"), { value: recap.lowest.value, days: days(recap.lowest) })}</li>
                  </ul>
                ))}
              <p className={styles["note"]}>{t("rc.note")}</p>
            </div>
          </Card>
          <Card>
            <div className={styles["form"]}>
              <div>
                <p className={styles["feelingName"]}>{t("rc.heat")}</p>
                <p className={styles["note"]}>{t(view === "year" ? "rc.heatLead.year" : "rc.heatLead")}</p>
              </div>
              {view === "month" ? (
                <MonthHeat recap={recap} month={month} today={today} label={fill(t("rc.heat.month.label"), { field: fieldName(field), month: nameOf(month) })} weekdays={t("rc.weekdays").split(",")} none={t("rc.cell.none")} future={t("rc.cell.future")} locale={locale} />
              ) : (
                year12 !== null && <YearHeat months={year12.months.map((m) => ({ month: m.month, recap: m.recap }))} label={fill(t("rc.heat.year.label"), { field: fieldName(field), year })} none={t("rc.cell.none")} future={t("rc.cell.future")} short={(m) => monthShort.format(new Date(`${m}-01T00:00:00Z`))} locale={locale} />
              )}
            </div>
          </Card>
        </div>
        <div className={styles["column"]}>
          {year12 !== null && (
            <Card>
              <div className={styles["form"]}>
                <p className={styles["feelingName"]}>{t("rc.monthsTitle")}</p>
                <table className={styles["plainTable"]}>
                  <thead>
                    <tr>
                      <th scope="col">{t("rc.monthsHeader.month")}</th>
                      <th scope="col">{t("rc.monthsHeader.recorded")}</th>
                      <th scope="col">{t("rc.monthsHeader.mean")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {year12.months.map(({ month: m, recap: r }) => (
                      <tr key={m}>
                        <th scope="row">{nameOf(m).replace(/\s\d{4}$/, "")}</th>
                        <td>{r === null ? "–" : `${r.recordedDays}/${r.days}`}</td>
                        <td>{r === null ? "–" : mean(r.mean)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <Card>
            <div className={styles["form"]}>
              <p className={styles["feelingName"]}>{t("rc.journal")}</p>
              {notes === null || notes.notes === 0 ? (
                <p className={styles["note"]}>{t("rc.journal.none")}</p>
              ) : (
                <>
                  <p className={styles["note"]}>{fill(t("rc.journal.notes"), { notes: notes.notes, written: notes.daysWritten, days: notes.days })}</p>
                  {notes.tags.length > 0 && (
                    <p className={styles["note"]}>
                      {t("rc.journal.tags")}: {notes.tags.map((x) => `#${x.tag} (${x.count})`).join(", ")}
                    </p>
                  )}
                </>
              )}
            </div>
          </Card>
          <Card>
            <div className={styles["form"]}>
              <p className={styles["feelingName"]}>{t("rc.soreness")}</p>
              {sore === null || sore.recordedDays === 0 ? (
                <p className={styles["note"]}>{t("rc.soreness.none")}</p>
              ) : (
                <>
                  <p className={styles["note"]}>{fill(t("rc.soreness.recorded"), { recorded: sore.recordedDays, days: sore.windowDays })}</p>
                  {soreGroups.length === 0 ? (
                    <p className={styles["note"]}>{t("rc.soreness.clear")}</p>
                  ) : (
                    <ul className={styles["facts"]}>
                      {soreGroups.map((g) => (
                        <li key={g}>{fill(t(sore.soreDays[g] === 1 ? "rc.soreness.group.one" : "rc.soreness.group.other"), { group: groupName(g), count: sore.soreDays[g] })}</li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </Card>
          {view === "month" && (
            <Card>
              <QuietRow>
                <Link to={`/assistant?ask=month&m=${month}`}>{t("rc.ask")}</Link>
              </QuietRow>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

/** Intensity step of a 1..5 value; the number is written in the cell as well, so the colour is never the only carrier. */
const level = (value: number | null): number => (value === null ? 0 : Math.min(5, Math.max(1, Math.round(value))));

interface MonthHeatProps {
  readonly recap: FeelingRecap;
  readonly month: Month;
  readonly today: IsoDate;
  readonly label: string;
  readonly weekdays: readonly string[];
  readonly none: string;
  readonly future: string;
  readonly locale: string;
}

/** The month as a table of weeks (Monday first): a real table, each cell a number with its date for screen readers. */
function MonthHeat({ recap, month, today, label, weekdays, none, future, locale }: MonthHeatProps) {
  const { from, to } = monthRange(month);
  const byDay = new Map(recap.cells.map((c) => [c.day, c.value] as const));
  const lead = weekdayIndex(from);
  const total = Math.ceil((lead + (Number(to.slice(8)) as number)) / 7) * 7;
  const weeks: (IsoDate | null)[][] = [];
  for (let i = 0; i < total; i += 7) {
    weeks.push(Array.from({ length: 7 }, (_, j) => {
      const n = i + j - lead;
      return n < 0 || n >= Number(to.slice(8)) ? null : addDays(from, n);
    }));
  }
  return (
    <table className={styles["heat"]} aria-label={label}>
      <thead>
        <tr>
          {weekdays.map((w) => (
            <th key={w} scope="col">
              {w}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week, i) => (
          <tr key={i}>
            {week.map((day, j) => {
              if (day === null) return <td key={j} data-empty="true" />;
              const isFuture = day > today;
              const value = byDay.get(day) ?? null;
              return (
                <td key={day} data-level={isFuture ? "future" : level(value)}>
                  <span aria-hidden="true" className={styles["heatDay"]}>
                    {Number(day.slice(8))}
                  </span>
                  <span className={styles["heatValue"]} aria-hidden="true">
                    {isFuture || value === null ? "" : value}
                  </span>
                  <VisuallyHidden>{`${formatShortDay(day, locale)}: ${isFuture ? future : value === null ? none : value}`}</VisuallyHidden>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface YearHeatProps {
  readonly months: readonly Readonly<{ month: Month; recap: FeelingRecap | null }>[];
  readonly label: string;
  readonly none: string;
  readonly future: string;
  readonly short: (month: Month) => string;
  readonly locale: string;
}

/** The year: one row per month, one small square per day. The values are in the cells' text for screen readers and in the month table beside it. */
function YearHeat({ months, label, none, future, short, locale }: YearHeatProps) {
  return (
    <table className={styles["yearHeat"]} aria-label={label}>
      <tbody>
        {months.map(({ month, recap }) => (
          <tr key={month}>
            <th scope="row">{short(month)}</th>
            {Array.from({ length: 31 }, (_, i) => {
              if (i >= Number(monthRange(month).to.slice(8))) return <td key={i} data-empty="true" />;
              const cell = recap?.cells[i];
              const stamp = `${month}-${String(i + 1).padStart(2, "0")}` as IsoDate;
              const value = cell?.value ?? null;
              return (
                <td key={i} data-level={cell === undefined ? "future" : level(value)}>
                  <VisuallyHidden>{`${formatShortDay(stamp, locale)}: ${cell === undefined ? future : value === null ? none : value}`}</VisuallyHidden>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
