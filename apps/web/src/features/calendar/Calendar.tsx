import { addDays, type IsoDate } from "@sinew/domain";
import { Button, Card, Disclosure, EmptyState, ErrorState, IconButton, PageHeader, SegmentedControl, Sheet, Skeleton, Snackbar } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { Icon } from "../../icons/Icon";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { useToday } from "../pantry/useKitchen";
import { buildMarks, keyTarget, monthGrid, parsePlace, sameMonth, shiftMonth, swipeStep, toSearch, weekDays, type CalendarView, type DayMarks, type Place } from "./calendar";
import styles from "./Calendar.module.css";
import { DaySummary } from "./DaySummary";
import { ExportIcs } from "./ExportIcs";
import { useCalendarFormat, type CalendarFormat } from "./format";
import { CheckGlyph, MealGlyph, SkipGlyph, WorkoutGlyph } from "./Glyphs";
import { ShiftSheet, type ShiftDone } from "./ShiftSheet";
import { useCalendarData } from "./useCalendarData";

/** `/calendar` — one calendar for meals, workouts and check-ins. Month or week; a day opens its summary (a sheet, or a side panel on a desktop). */
export function Calendar() {
  return <WithRuntime>{(runtime) => <CalendarScreen runtime={runtime} />}</WithRuntime>;
}

const WIDE = "(min-width: 68.75rem)";

/** True on a desktop-sized window (where the day opens beside the month); read again when the window changes. Without `matchMedia` (a test) it is false. */
function useWide(): boolean {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;
  const [wide, setWide] = useState(query?.matches ?? false);
  useEffect(() => {
    if (query === null) return;
    const update = (): void => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return wide;
}

function CalendarScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useCalendarFormat();
  const { t, tf } = format;
  const today = useToday(runtime);
  const wide = useWide();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const state = useCalendarData(runtime);
  const [notice, setNotice] = useState<{ readonly text: string; readonly undo?: ShiftDone["undo"]; readonly error?: boolean } | null>(null);
  const ctx = runtime.data.ctx;
  const place = useMemo(() => parsePlace(params, today), [params, today]);

  const days = useMemo<readonly IsoDate[]>(() => (place.view === "month" ? monthGrid(place.date).flat() : weekDays(place.date)), [place.view, place.date]);
  const marks = useMemo(() => (state.status === "ready" ? buildMarks(days, state.input, today) : null), [state, days, today]);
  // The open day may be outside the days shown (a shared link): its marks are worked out on their own.
  const openDay = place.day ?? (wide ? today : null);
  const openMarks = useMemo(() => (state.status === "ready" && openDay !== null ? (marks?.get(openDay) ?? buildMarks([openDay], state.input, today).get(openDay) ?? null) : null), [state, marks, openDay, today]);

  const undo = useCallback(
    async (step: ShiftDone["undo"]): Promise<void> => {
      const done = await step(ctx);
      setNotice(done.ok ? { text: format.t("shift.undone") } : { text: format.tf("shift.failed", { reason: done.error }), error: true });
    },
    [ctx, format],
  );

  const touch = useRef({ x: 0, y: 0 });
  const refocus = useRef<IsoDate | null>(null);
  // Keys move between days (SNW-974) only while a day of the grid has the focus, so the page still scrolls with the arrows elsewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const from = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-day]")?.dataset["day"] : undefined;
      if (event.altKey || event.ctrlKey || event.metaKey || from === undefined) return;
      const next = keyTarget(event.key, from as IsoDate, place.view);
      if (next === null) return;
      event.preventDefault();
      refocus.current = next;
      void navigate({ pathname: "/calendar", search: toSearch({ view: place.view, date: next, day: next }, today) }, { replace: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, place.view, today]);
  useEffect(() => {
    if (refocus.current === null) return;
    document.querySelector<HTMLElement>(`[data-day="${refocus.current}"]`)?.focus();
    refocus.current = null;
  });

  if (state.status === "failed") return <ErrorState retry title={t("title")}>{tf("failed", { message: state.message })}</ErrorState>;
  if (state.status === "loading" || marks === null) return <Skeleton />;

  const go = (next: { readonly view: CalendarView; readonly date: IsoDate; readonly day?: IsoDate | null; readonly shift?: boolean }): void => void navigate({ pathname: "/calendar", search: toSearch(next, today) }, { replace: true });
  const step = (direction: 1 | -1): void => go({ view: place.view, date: place.view === "month" ? shiftMonth(place.date, direction) : addDays(place.date, 7 * direction), day: place.day });
  const open = (day: IsoDate): string => `/calendar${toSearch({ view: place.view, date: place.date, day }, today)}`;
  const close = (): void => go({ view: place.view, date: place.date, day: null });
  const shiftHref = (day: IsoDate): string => `/calendar${toSearch({ view: place.view, date: place.date, day, shift: true }, today)}`;
  const problems: Problem[] = state.unreadable.map((row) => ({ kind: "unreadable", row }));
  const label = place.view === "month" ? format.month(place.date) : tf("range", { from: format.dayShort(days[0] ?? place.date), to: format.dayShort(days[6] ?? place.date) });
  const hasAnything = state.input.plan.length + state.input.log.length + state.input.workouts.length + state.input.done.length + state.input.skipped.size > 0;

  const main = (
    <div
      onTouchStart={(event) => {
        const point = event.touches[0];
        if (point !== undefined) {
          touch.current = { x: point.clientX, y: point.clientY };
        }
      }}
      onTouchEnd={(event) => {
        const point = event.changedTouches[0];
        const direction = point === undefined ? null : swipeStep(point.clientX - touch.current.x, point.clientY - touch.current.y);
        if (direction !== null) step(direction);
      }}
    >
      <div className={styles["bar"]}>
        <div className={styles["nav"]}>
          <IconButton label={t(place.view === "month" ? "prev.month" : "prev.week")} onClick={() => step(-1)}>
            <Icon name="back" />
          </IconButton>
          <h2 className={styles["label"]} aria-live="polite">
            {label}
          </h2>
          <IconButton label={t(place.view === "month" ? "next.month" : "next.week")} onClick={() => step(1)}>
            <Icon name="forward" />
          </IconButton>
          <Button variant="tonal" onClick={() => go({ view: place.view, date: today, day: place.day })} disabled={place.view === "month" ? sameMonth(place.date, today) : days.includes(today)}>
            {t("today")}
          </Button>
        </div>
        <SegmentedControl
          label={t("view")}
          options={[
            { value: "month", label: t("view.month") },
            { value: "week", label: t("view.week") },
          ]}
          value={place.view}
          onChange={(view) => go({ view, date: place.date, day: place.day })}
        />
      </div>

      {!hasAnything && (
        <EmptyState title={t("empty")}>{t("emptyBody")}</EmptyState>
      )}

      {place.view === "month" ? (
        <MonthGrid place={place} selected={openDay} today={today} marks={marks} format={format} open={open} />
      ) : (
        <WeekList place={place} selected={openDay} days={days} today={today} marks={marks} format={format} open={open} />
      )}

      <ul className={styles["legend"]} aria-label={t("legend")}>
        <li>
          <MealGlyph state="partial" />
          {t("legend.short.meals")}
        </li>
        <li>
          <WorkoutGlyph state="done" />
          {t("legend.short.workout")}
        </li>
        <li>
          <CheckGlyph />
          {t("legend.short.checkin")}
        </li>
        <li>
          <SkipGlyph />
          {t("legend.short.skip")}
        </li>
      </ul>
      <Disclosure title={t("legend.detail")}>
        <ul className={styles["legendLong"]}>
          <li>{t("legend.meals")}</li>
          <li>{t("legend.workout")}</li>
          <li>{t("legend.checkin")}</li>
          <li>{t("legend.skip")}</li>
        </ul>
      </Disclosure>
      <ExportIcs input={state.input} today={today} now={ctx.now} format={format} />
      <Problems problems={problems} foods={new Map()} />
    </div>
  );

  const panel = openDay !== null && openMarks !== null ? <DayPanel day={openDay} marks={openMarks} today={today} format={format} shiftHref={shiftHref(openDay)} /> : null;

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("lead")} />
      {wide ? (
        <div className={styles["desk"]}>
          <div className={styles["deskMain"]}>{main}</div>
          <aside className={styles["deskAside"]} aria-label={openDay === null ? t("title") : format.dayLong(openDay)}>
            {panel}
          </aside>
        </div>
      ) : (
        <>
          {main}
          {panel !== null && openDay !== null && !place.shift && (
            <Sheet title={format.dayLong(openDay)} subtitle={dayKind(openDay, today, format)} closeLabel={t("sheet.close")} onClose={close}>
              <DaySummary marks={openMarks ?? emptyMarks(openDay)} format={format} today={today} shiftHref={shiftHref(openDay)} />
            </Sheet>
          )}
        </>
      )}
      {place.shift && openDay !== null && openMarks !== null && (
        <ShiftSheet
          day={openDay}
          marks={openMarks}
          source={{ plan: state.input.plan, workouts: state.input.workouts }}
          ctx={ctx}
          format={format}
          onClose={() => go({ view: place.view, date: place.date, day: openDay })}
          onDone={(done) => {
            setNotice({ text: done.text, undo: done.undo });
            // On a phone the day sheet would cover «Annulla»: it closes too; on a desktop the side panel stays.
            go({ view: place.view, date: place.date, day: wide ? openDay : null });
          }}
        />
      )}
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          {...(notice.undo !== undefined
            ? {
                action: (
                  <Button variant="text" onClick={() => void undo(notice.undo as ShiftDone["undo"])}>
                    {t("shift.undo")}
                  </Button>
                ),
              }
            : {})}
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}

const emptyMarks = (day: IsoDate): DayMarks => ({ day, meals: { planned: 0, eaten: 0, extra: 0, state: "none" }, workouts: { planned: [], done: [], pairs: [], extra: [], state: "none" }, skipped: false, checkedIn: false });

function dayKind(day: IsoDate, today: IsoDate, format: CalendarFormat): string {
  return day === today ? format.t("sheet.today") : day < today ? format.t("sheet.past") : format.t("sheet.future");
}

/** The summary beside the month on a desktop. */
function DayPanel({ day, marks, today, format, shiftHref }: { readonly day: IsoDate; readonly marks: DayMarks; readonly today: IsoDate; readonly format: CalendarFormat; readonly shiftHref: string }) {
  return (
    <Card level="low" className={styles["panel"]}>
      <h2 className={styles["panelTitle"]}>{format.dayLong(day)}</h2>
      <p className={styles["panelKind"]}>{dayKind(day, today, format)}</p>
      <DaySummary marks={marks} format={format} today={today} shiftHref={shiftHref} />
    </Card>
  );
}

interface GridProps {
  readonly place: Place;
  /** The day whose summary is open. */
  readonly selected: IsoDate | null;
  readonly today: IsoDate;
  readonly marks: ReadonlyMap<IsoDate, DayMarks>;
  readonly format: CalendarFormat;
  readonly open: (day: IsoDate) => string;
}

/** The marks of a day as shapes: meals, workout, skipped check-in. */
function Marks({ marks }: { readonly marks: DayMarks }) {
  if (marks.meals.state === "none" && marks.workouts.state === "none" && !marks.skipped) return null;
  return (
    <span className={styles["marks"]} aria-hidden="true">
      {marks.meals.state !== "none" && <MealGlyph state={marks.meals.state} />}
      {marks.workouts.state !== "none" && <WorkoutGlyph state={marks.workouts.state} />}
      {marks.skipped && <SkipGlyph />}
      {marks.checkedIn && <CheckGlyph />}
    </span>
  );
}

function MonthGrid({ place, selected, today, marks, format, open }: GridProps) {
  const rows = monthGrid(place.date);
  const header = weekDays(today);
  return (
    <table className={styles["month"]} aria-label={format.tf("grid", { month: format.month(place.date) })}>
      <thead>
        <tr>
          {header.map((day) => (
            <th key={day} scope="col" className={styles["weekday"]} abbr={format.weekdayLong(day)}>
              {format.weekdayShort(day)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row[0]}>
            {row.map((day) => {
              const m = marks.get(day);
              return (
                <td key={day} className={styles["cell"]}>
                  <Link
                    to={open(day)}
                    replace
                    data-day={day}
                    className={styles["day"]}
                    data-outside={sameMonth(day, place.date) ? undefined : "true"}
                    data-today={day === today ? "true" : undefined}
                    data-selected={day === selected ? "true" : undefined}
                    aria-current={day === today ? "date" : undefined}
                    aria-label={`${format.dayLong(day)}: ${m === undefined ? format.t("d.nothing") : format.describe(m)}`}
                  >
                    <span className={styles["number"]}>{format.dayNumber(day)}</span>
                    {m !== undefined && <Marks marks={m} />}
                  </Link>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function WeekList({ place, selected, days, today, marks, format, open }: GridProps & { readonly days: readonly IsoDate[] }) {
  return (
    <ul className={styles["week"]} aria-label={format.tf("weekList", { from: format.dayShort(days[0] ?? place.date), to: format.dayShort(days[6] ?? place.date) })}>
      {days.map((day) => {
        const m = marks.get(day);
        return (
          <li key={day}>
            <Link
              to={open(day)}
              replace
              data-day={day}
              className={styles["row"]}
              data-today={day === today ? "true" : undefined}
              data-selected={day === selected ? "true" : undefined}
              aria-current={day === today ? "date" : undefined}
            >
              <span className={styles["rowDay"]}>
                <span className={styles["rowWeekday"]}>{format.weekdayShort(day)}</span>
                <span className={styles["number"]}>{format.dayNumber(day)}</span>
              </span>
              <span className={styles["rowText"]}>{m === undefined ? format.t("d.nothing") : format.describe(m)}</span>
              {m !== undefined && <Marks marks={m} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
