import { MEAL_TIMES_COLLECTION } from "@sinew/data";
import { addDays, mealAt, type IsoDate, type MealLogEntry } from "@sinew/domain";
import { Button, buttonClassName, Card, Disclosure, EmptyState, ErrorState, List, ListItem, QuietRow, Section, Skeleton, Snackbar } from "@sinew/ui";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { markEaten, RECURRING_COLLECTION, unmarkEaten } from "../mealplan/actions";
import { diaryBars } from "../mealplan/diary";
import { DIARY_MESSAGES } from "../mealplan/diary-messages";
import { MacroBars } from "../mealplan/MacroBars";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { buildDay, verdictOf } from "../mealplan/mealplan";
import { useMealPlan } from "../mealplan/useMealPlan";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import { mealTimesOf } from "../supplements/useSupplements";
import { laterMeals, nextMeal, type NextMeal } from "./today";
import styles from "./Today.module.css";

/** Today is always the day view of the plan. */
const PLAN_HREF = "/meals?view=day";
const LIMITS_HREF = "/meals?view=day&sheet=targets";
const OTHER_HREF = "/meals?view=day&sheet=other&slot=";

const OffPlan = lazy(async () => ({ default: (await import("./OffPlan")).OffPlan }));
const Recurring = lazy(async () => ({ default: (await import("./Recurring")).Recurring }));

type Undo = { readonly entries: readonly MealLogEntry[]; readonly meal: string };
type Notice = { readonly text: string; readonly error?: boolean; readonly undo?: Undo };

/** What was eaten against what is planned and the limits, the next meal, and the one tap that marks it eaten (with undo). */
export function Meals({ runtime, today, onSettled }: { readonly runtime: AppRuntime; readonly today: IsoDate; /** Called once the meals have been read (drawn or failed): what comes below can be drawn without being pushed. */ readonly onSettled: () => void }) {
  const t = useCatalog(TODAY_MESSAGES);
  const d = useCatalog(DIARY_MESSAGES);
  const format = useMealFormat(MEALPLAN_CORE);
  const state = useMealPlan(runtime);
  const recurring = useCollection(runtime, RECURRING_COLLECTION);
  const mealTimes = useCollection(runtime, MEAL_TIMES_COLLECTION);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const ctx = runtime.data.ctx;
  const reserved = useReserved("meals");
  // Once the day's bars have scrolled above the screen, their short form stays at the top of it (SNW-8300).
  const [bars, watchBars] = useState<HTMLDivElement | null>(null);
  const [scrolledPast, setScrolledPast] = useState(false);
  useEffect(() => {
    if (bars === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setScrolledPast(entry !== undefined && !entry.isIntersecting && entry.boundingClientRect.top < 0));
    observer.observe(bars);
    return () => observer.disconnect();
  }, [bars]);
  const settled = state.status !== "loading";
  useEffect(() => {
    if (settled) onSettled();
  }, [settled, onSettled]);

  // The whole column keeps its room (the meals, the next meal to mark, the recurring ones): whatever the data adds below the meals would push the parts under them.
  if (state.status === "loading") {
    return (
      <div className={`${styles["room"]} ${styles["reserving"]}`} style={reserved.room} aria-busy="true">
        <Section title={t("td.meals")}>
          <Skeleton height="calc(var(--room, 13.5rem) - 2.5rem)" />
        </Section>
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <Section title={t("td.meals")}>
        <ErrorState retry title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }

  const { data } = state;
  const targets = state.targets.status === "ok" ? state.targets.targets : {};
  const day = buildDay(today, data, targets);
  const planVerdict = verdictOf(day.deltas);
  const next = nextMeal(day);
  const later = laterMeals(day);
  const eaten = day.consumed;
  // «I ate something else» opens on the meal of this hour, by the person's own meal times (SNW-1101): the usual case has nothing to change there.
  const clock = new Date(ctx.now());
  const hereSlot = mealAt(clock.getHours() * 60 + clock.getMinutes(), mealTimesOf(mealTimes.status === "ready" ? mealTimes.records : []));
  const otherHref = `${OTHER_HREF}${hereSlot}`;
  // «As yesterday»: only while this meal has nothing logged today, so the one tap can never double a meal.
  const asYesterdayOffered = !data.log.some((e) => e.day === today && e.slot === hereSlot) && data.log.some((e) => e.day === addDays(today, -1) && e.slot === hereSlot);

  const mark = async (meal: NextMeal): Promise<void> => {
    setBusy(true);
    const entries: MealLogEntry[] = [];
    let failure: string | null = null;
    for (const line of meal.lines) {
      const done = await markEaten(ctx, line.item, data.recipes);
      if (!done.ok) {
        failure = done.error;
        break;
      }
      entries.push(done.value);
    }
    setBusy(false);
    if (failure !== null) setNotice({ text: fill(format.t("mp.failed"), { reason: failure }), error: true });
    else setNotice({ text: fill(format.t("eat.done"), { name: format.slot(meal.slot) }), undo: { entries, meal: format.slot(meal.slot) } });
  };

  const asYesterday = async (): Promise<void> => {
    setBusy(true);
    const logged = await (await import("../mealplan/others")).logYesterday(ctx, data, today, hereSlot);
    setBusy(false);
    if (!logged.ok) setNotice({ text: fill(format.t("mp.failed"), { reason: logged.error }), error: true });
    else setNotice({ text: fill(format.t("eat.done"), { name: format.slot(hereSlot) }), undo: { entries: logged.value, meal: format.slot(hereSlot) } });
  };

  const takeBack = async (entry: MealLogEntry): Promise<void> => {
    const removed = await unmarkEaten(ctx, [entry], data.recipes, today);
    setNotice(removed.ok ? { text: fill(format.t("eat.undone"), { name: format.slot(entry.slot) }) } : { text: fill(format.t("mp.failed"), { reason: removed.error }), error: true });
  };

  const undo = async (undone: Undo): Promise<void> => {
    const removed = await unmarkEaten(ctx, undone.entries, data.recipes, today);
    setNotice(removed.ok ? { text: fill(format.t("eat.undone"), { name: undone.meal }) } : { text: fill(format.t("mp.failed"), { reason: removed.error }), error: true });
  };

  const undoable = notice?.undo;

  return (
    <div ref={reserved.ref} className={styles["room"]}>
      <Section
        title={t("td.meals")}
        action={
          <Link className={buttonClassName("text")} to={PLAN_HREF}>
            {t("td.openPlan")}
          </Link>
        }
      >
        <div className={styles["mealsBody"]}>
          {day.items === 0 && eaten === null ? (
            <EmptyState
              title={t("td.noPlan")}
              action={
                <div className={styles["actions"]}>
                  <Link className={buttonClassName("tonal")} to={PLAN_HREF}>{t("td.planMeals")}</Link>
                  <Link className={buttonClassName("tonal")} to={otherHref}>{format.t("other.open")}</Link>
                </div>
              }
            >
              {t("td.noPlanBody")}
            </EmptyState>
          ) : (
            <Card level="plain">
              <div ref={watchBars}>
                <MacroBars bars={diaryBars(day, targets)} format={format} open limitsHref={LIMITS_HREF} />
              </div>
              {day.items > 0 && day.planned.kcal !== null && <p className={styles["note"]}>{fill(d("dy.planned"), { value: format.figure(day.planned.kcal) })}{planVerdict !== null && planVerdict !== "ok" && ` · ${format.verdictWord(planVerdict)}`}</p>}
              <QuietRow>
                <Link to={otherHref}>{format.t("other.open")}</Link>
              </QuietRow>
              {asYesterdayOffered && (
                <QuietRow>
                  <button type="button" disabled={busy} onClick={() => void asYesterday()}>
                    {fill(t("td.asYesterday"), { slot: format.slot(hereSlot) })}
                  </button>
                </QuietRow>
              )}
            </Card>
          )}
        </div>
        {day.offPlan.length > 0 && (
          <Disclosure title={t("td.offPlan")} meta={String(day.offPlan.length)}>
            <Suspense fallback={<Skeleton height="3.5rem" />}>
              <OffPlan lines={day.offPlan} onTakeBack={(entry) => void takeBack(entry)} />
            </Suspense>
          </Disclosure>
        )}
        {state.unreadable.length > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(state.unreadable.length) })}</p>}
      </Section>

      {day.items > 0 && (
        <Section title={t("td.next")}>
          {next === null ? (
            <p className={styles["note"]}>{t("td.allEaten")}</p>
          ) : (
            <List plain label={t("td.next")}>
              <ListItem
                title={format.slot(next.slot)}
                description={
                  <>
                    <span>{next.lines.map((line) => (line.name === "" ? format.t("mp.unknownFood") : line.name)).join(" · ")}</span>
                    <span>{next.kcal === null ? "?" : `${format.figure(next.kcal)} kcal`}</span>
                  </>
                }
                action={
                  <Button aria-label={fill(t("td.nextAria"), { meal: format.slot(next.slot) })} busy={busy} onClick={() => void mark(next)}>
                    {format.t("eat.mark")}
                  </Button>
                }
              />
            </List>
          )}
        </Section>
      )}

      {later.length > 0 && (
        <Section title={t("td.later")}>
          <List plain label={t("td.later")}>
            {later.map((meal) => (
              <ListItem
                key={meal.slot}
                title={format.slot(meal.slot)}
                description={<span>{meal.lines.map((line) => (line.name === "" ? format.t("mp.unknownFood") : line.name)).join(" · ")}</span>}
                value={meal.kcal === null ? "?" : `${format.figure(meal.kcal)} kcal`}
              />
            ))}
          </List>
        </Section>
      )}

      {recurring.status === "ready" && recurring.records.length > 0 && (
        <Suspense fallback={<Skeleton height="7.5rem" />}>
          <Recurring runtime={runtime} today={today} data={data} />
        </Suspense>
      )}

      {scrolledPast && (
        <div className={styles["compact"]} data-testid="day-compact" aria-hidden="true">
          <MacroBars bars={diaryBars(day, targets)} format={format} open compact />
        </div>
      )}

      {notice !== null && (
        <Snackbar
          {...(notice.error ? { error: true } : {})}
          action={
            undoable === undefined ? undefined : (
              <Button variant="text" onClick={() => void undo(undoable)}>
                {format.t("mp.undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </div>
  );
}
