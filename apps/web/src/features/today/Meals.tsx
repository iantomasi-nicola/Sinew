import { NUTRITION_TARGET_KEYS } from "@sinew/data";
import type { IsoDate, MealLogEntry } from "@sinew/domain";
import { Button, buttonClassName, Card, EmptyState, ErrorState, List, ListItem, Metric, QuietRow, Section, Skeleton, Snackbar } from "@sinew/ui";
import { lazy, Suspense, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { markEaten, RECURRING_COLLECTION, unmarkEaten } from "../mealplan/actions";
import { Gaps } from "../mealplan/Deltas";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { buildDay } from "../mealplan/mealplan";
import { useMealPlan } from "../mealplan/useMealPlan";
import { fill } from "../pantry/format";
import { TODAY_MESSAGES } from "./messages";
import { useReserved } from "./reserved";
import { laterMeals, nextMeal, slotAt, type NextMeal } from "./today";
import styles from "./Today.module.css";

/** Today is always the day view of the plan. */
const PLAN_HREF = "/meals?view=day";
const OTHER_HREF = "/meals?view=day&sheet=other&slot=";

const Recurring = lazy(async () => ({ default: (await import("./Recurring")).Recurring }));

type Undo = { readonly entries: readonly MealLogEntry[]; readonly meal: string };
type Notice = { readonly text: string; readonly error?: boolean; readonly undo?: Undo };

/** What was eaten against what is planned and the limits, the next meal, and the one tap that marks it eaten (with undo). */
export function Meals({ runtime, today }: { readonly runtime: AppRuntime; readonly today: IsoDate }) {
  const t = useCatalog(TODAY_MESSAGES);
  const format = useMealFormat(MEALPLAN_CORE);
  const state = useMealPlan(runtime);
  const recurring = useCollection(runtime, RECURRING_COLLECTION);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const ctx = runtime.data.ctx;
  const reserved = useReserved("meals");

  // The whole column keeps its room (the meals, the next meal to mark, the recurring ones): whatever the data adds below the meals would push the parts under them.
  if (state.status === "loading") {
    return (
      <div className={`${styles["room"]} ${styles["reserving"]}`} style={reserved.room}>
        <Section title={t("td.meals")}>
          <Skeleton height="calc(var(--room, 16.5rem) - 2.5rem)" />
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
  const limitsSet = state.targets.status === "ok";
  const targets = state.targets.status === "ok" ? state.targets.targets : {};
  const day = buildDay(today, data, targets);
  const next = nextMeal(day);
  const later = laterMeals(day);
  const eaten = day.consumed;
  // «I ate something else» opens on the meal of this hour: the usual case has nothing to change there.
  const otherHref = `${OTHER_HREF}${slotAt(new Date(ctx.now()).getHours())}`;
  const plannedKcal = day.planned.kcal;
  const kcalShare = eaten === null || eaten.kcal === null || plannedKcal === null || plannedKcal.amount <= 0 ? 0 : Math.min(1, eaten.kcal.amount / plannedKcal.amount);
  const unit = (key: (typeof NUTRITION_TARGET_KEYS)[number]): string => format.unit(key);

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

  const undo = async (undone: Undo): Promise<void> => {
    const removed = await unmarkEaten(ctx, undone.entries, data.recipes, today);
    setNotice(removed.ok ? { text: fill(format.t("eat.undone"), { name: undone.meal }) } : { text: fill(format.t("mp.failed"), { reason: removed.error }), error: true });
  };

  const undoable = notice?.undo;

  return (
    <div ref={reserved.ref} className={styles["room"]}>
      {day.items > 0 && (
        <Section title={t("td.next")}>
          {next === null ? (
            <p className={styles["note"]}>{t("td.allEaten")}</p>
          ) : (
            <List label={t("td.next")}>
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
            <Card>
              <Metric
                size="figure"
                label={format.t("mp.eaten")}
                value={eaten === null ? "0" : eaten.kcal === null ? null : format.figure(eaten.kcal)}
                unit="kcal"
                {...(day.items === 0 ? {} : { note: fill(t(eaten === null ? "td.notLoggedOf" : "td.eatenOf"), { value: format.figure(day.planned.kcal) }) })}
              />
              {day.items > 0 && (
                <span className={`${styles["bar"]} ${styles["kcalBar"]}`} aria-hidden="true" style={{ "--share": kcalShare } as CSSProperties} />
              )}
              <dl className={styles["macros"]}>
                {NUTRITION_TARGET_KEYS.filter((key) => key !== "kcal").map((key) => {
                  const done = eaten === null ? null : eaten[key];
                  const planned = day.planned[key];
                  const share = day.items === 0 || planned === null || planned.amount <= 0 || done === null ? 0 : Math.min(1, done.amount / planned.amount);
                  // Nothing logged is 0; a macro that was logged without data stays «–» (unknown), never 0.
                  const eatenText = eaten === null ? "0" : format.figure(done);
                  return (
                    <div key={key} className={styles["macro"]}>
                      <dt>{format.t(`n.${key}`)}</dt>
                      <dd>
                        {day.items === 0
                          ? fill(t("td.macroEaten"), { eaten: eatenText, unit: unit(key) })
                          : fill(t("td.macroOf"), { eaten: eatenText, planned: format.figure(planned), unit: unit(key) })}
                      </dd>
                      <span className={styles["bar"]} aria-hidden="true" style={{ "--share": share } as CSSProperties} />
                    </div>
                  );
                })}
              </dl>
              {/* Without limits the invitation to set them lives once, on the plan (where they are used): Today does not repeat it. */}
              {limitsSet && (
                <div className={styles["block"]}>
                  <p className={styles["caption"]}>{t("td.vsLimits")}</p>
                  <Gaps model={day} format={format} compact open />
                </div>
              )}
              <QuietRow>
                <Link to={otherHref}>{format.t("other.open")}</Link>
              </QuietRow>
            </Card>
          )}
        </div>
        {state.unreadable.length > 0 && <p className={styles["note"]}>{fill(t("td.unreadable"), { count: String(state.unreadable.length) })}</p>}
      </Section>

      {later.length > 0 && (
        <Section title={t("td.later")}>
          <List label={t("td.later")}>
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
