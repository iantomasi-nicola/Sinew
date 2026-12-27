import { dosesOn, groupByClock, stockState, supplementAdherence, supplementStreak, type Dose, type DoseGroup, type IsoDate, type Supplement, type SupplementMealToken } from "@sinew/domain";
import { Badge, BarChart, Button, buttonClassName, Card, Chevron, DayStrip, EmptyState, ErrorState, List, ListItem, Metric, PageHeader, Section, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatNumber } from "../checkin/format";
import { useMealFormat } from "../mealplan/format";
import { MEALPLAN_CORE } from "../mealplan/messages-core";
import { swipeOf } from "../gestures/swipeOf";
import { GestureHint } from "../gestures/Hint";
import { saveSupplement, takeDoses, untakeDoses, type Target } from "./actions";
import { SUPPLEMENT_MESSAGES } from "./messages";
import { MealTimesSheet } from "./MealTimesSheet";
import { SupplementSheet } from "./SupplementSheet";
import styles from "./Supplements.module.css";
import { isMealToken, slotText } from "./tokens";
import { useMoment, useSupplements } from "./useSupplements";

const NEW = "new";
const TIMES = "times";
const WEEKDAY_KEYS = [0, 1, 2, 3, 4, 5, 6] as const;

/** `/checkin/supplements` — the supplements of a day by time, ticked with one tap, with the stock and the adherence of the week. */
export function Supplements() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: () => Promise<void>;
}

const targetOf = (d: Dose): Target => ({ supplementId: d.supplement.id, slot: d.slot });

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SUPPLEMENT_MESSAGES);
  const { locale } = useLocale();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const state = useSupplements(runtime);
  const now = useMoment(runtime);
  const [picked, setPicked] = useState<IsoDate | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const ctx = runtime.data.ctx;
  const day = picked ?? now.day;
  const ready = state.status === "ready" ? state : null;

  const doses = useMemo(() => (ready === null ? [] : dosesOn(day, ready.supplements, ready.intakes, ready.meals, now)), [ready, day, now]);
  const groups = useMemo(() => groupByClock(doses), [doses]);
  const week = useMemo(() => (ready === null ? null : supplementAdherence(ready.supplements, ready.intakes, ready.meals, now)), [ready, now]);

  const streak = useMemo(() => (ready === null ? 0 : supplementStreak(ready.supplements, ready.intakes, ready.meals, now)), [ready, now]);

  const failed = (reason: string): void => setNotice({ text: fill(t("sup.failedWrite"), { reason }), error: true });

  const untake = async (targets: readonly Target[], text: string): Promise<void> => {
    const done = await untakeDoses(ctx, targets, day);
    if (done.ok) setNotice({ text });
    else failed(done.error);
  };
  const take = async (targets: readonly Target[], text: string): Promise<void> => {
    const done = await takeDoses(ctx, targets, day, now);
    if (done.ok) setNotice({ text, undo: () => untake(targets, t("sup.undone")) });
    else failed(done.error);
  };

  const sheet = params.get("sheet");
  const editing = sheet === null || sheet === NEW || sheet === TIMES || ready === null ? null : (ready.supplements.find((s) => s.id === sheet) ?? null);
  const closeSheet = (): void => void navigate("/checkin/supplements", { replace: true });
  const undoRemoval = (removed: Supplement) => async (): Promise<void> => {
    const back = await saveSupplement(ctx, removed);
    if (back.ok) setNotice({ text: t("sup.undone") });
    else failed(back.error);
  };

  if (state.status === "failed") return <ErrorState retry title={t("sup.failed")}>{fill(t("sup.failedBody"), { message: state.message })}</ErrorState>;
  if (ready === null) return <Skeleton height="12rem" />;

  const empty = ready.supplements.length === 0;
  const add = (label: string) => (
    <Link className={buttonClassName("filled")} to={`?sheet=${NEW}`}>
      {label}
    </Link>
  );

  const slotName = (token: SupplementMealToken): string => t(`sup.slot.${token}`);

  /** The clock time of a group, with the name of the moment when every dose of it is tied to the same one («13:30 · After lunch»). */
  const headingOf = (group: DoseGroup): string => {
    const moments = [...new Set(group.doses.map((d) => d.slot).filter(isMealToken))];
    const only = moments.length === 1 && group.doses.every((d) => isMealToken(d.slot)) ? moments[0] : undefined;
    return only === undefined ? group.clock : `${group.clock} · ${slotName(only)}`;
  };

  const lowStock = (s: Supplement): string | null => {
    const stock = stockState(s);
    if (stock.kind === "empty") return t("sup.stock.empty");
    if (stock.kind !== "low") return null;
    if (stock.days === 0) return t("sup.stock.low.zero");
    return stock.days === 1 ? t("sup.stock.low.one") : fill(t("sup.stock.low"), { days: String(stock.days) });
  };

  const statusOf = (d: Dose): string | null => {
    switch (d.status) {
      case "taken":
        return fill(t("sup.status.taken"), { time: d.intake?.takenAt ?? "" });
      case "late":
        return t("sup.status.late");
      case "overdue":
        return t("sup.status.overdue");
      case "missed":
        return t("sup.status.missed");
      default:
        return null;
    }
  };

  const doseRow = (d: Dose) => {
    const { name } = d.supplement;
    const taken = d.intake !== null;
    const detail = [d.supplement.dose, d.supplement.withFood ? t("sup.withFood") : undefined].filter((x): x is string => x !== undefined);
    const low = lowStock(d.supplement);
    const status = statusOf(d);
    return (
      <ListItem
        key={`${d.supplement.id}|${d.slot}`}
        {...(taken ? {} : { ...swipeOf("sup.take"), onSwipeAway: () => void take([targetOf(d)], fill(t("sup.noted"), { name })) })}
        title={name}
        description={
          <>
            {detail.length > 0 && <span>{detail.join(" · ")}</span>}
            {status !== null && <span className={d.status === "overdue" || d.status === "missed" ? styles["warn"] : undefined}>{status}</span>}
            {low !== null && (
              <span>
                <Badge tone="accent">{low}</Badge>
              </span>
            )}
          </>
        }
        action={
          taken ? (
            <Button variant="text" aria-label={fill(t("sup.untakeAria"), { name, clock: d.clock })} onClick={() => void untake([targetOf(d)], fill(t("sup.unnoted"), { name }))}>
              {t("sup.untake")}
            </Button>
          ) : (
            <Button variant="tonal" aria-label={fill(t("sup.takeAria"), { name, clock: d.clock })} onClick={() => void take([targetOf(d)], fill(t("sup.noted"), { name }))}>
              {t("sup.take")}
            </Button>
          )
        }
      />
    );
  };

  const groupSection = (group: DoseGroup) => {
    const pending = group.doses.filter((d) => d.intake === null);
    return (
      <Section
        key={group.clock}
        title={headingOf(group)}
        {...(pending.length > 1
          ? {
              action: (
                <Button variant="text" aria-label={fill(t("sup.takeAllAria"), { clock: group.clock })} onClick={() => void take(pending.map(targetOf), fill(t("sup.notedAll"), { count: String(pending.length) }))}>
                  {t("sup.takeAll")}
                </Button>
              ),
            }
          : {})}
      >
        <List>{group.doses.map(doseRow)}</List>
      </Section>
    );
  };

  const dayView = empty ? (
    <EmptyState title={t("sup.empty")} action={add(t("sup.emptyAdd"))}>
      {t("sup.emptyBody")}
    </EmptyState>
  ) : (
    <>
      <DayStrip format={dayStrip} label={t("sup.day")} anchor={day} value={day} max={now.day} onChange={setPicked} />
      {groups.length === 0 ? <EmptyState title={t("sup.nothingToday")}>{t("sup.nothingTodayBody")}</EmptyState> : groups.map(groupSection)}
    </>
  );

  const usesMeals = ready.supplements.some((s) => s.active && s.times.some(isMealToken));
  const adherence =
    week === null || empty ? null : (
      <Card>
        <Metric
          size="display"
          label={t("sup.adherence")}
          value={week.ratio === null ? null : formatNumber(week.ratio * 100, locale, 0)}
          unit="%"
          missing="?"
          note={week.ratio === null ? t("sup.adherenceNone") : fill(t("sup.adherenceNote"), { taken: String(week.taken), expected: String(week.expected) })}
        />
        {streak >= 2 && <p className={styles["note"]}>{fill(t("sup.streak"), { count: String(streak) })}</p>}
        {week.days.some((d) => d.taken > 0) && (
          <BarChart
            label={t("sup.chart.label")}
            emptyLabel={t("sup.chart.empty")}
            loadingLabel={t("sup.chart.loading")}
            tableLabel={t("sup.chart.table")}
            hintLabel={t("sup.chart.hint")}
            headers={{ category: t("sup.day"), value: t("sup.adherence") }}
            missingLabel="?"
            formatValue={(v) => `${formatNumber(v, locale, 0)} %`}
            bars={week.days.map((d) => ({ label: dayStrip.weekday(d.day), value: d.expected === 0 ? null : (d.taken / d.expected) * 100 }))}
          />
        )}
      </Card>
    );

  const scheduleOf = (s: Supplement): string => {
    const times = s.times.map((x) => slotText(x, slotName)).join(", ");
    const days = s.days.length === 0 ? t("sup.everyDay") : WEEKDAY_KEYS.filter((n) => s.days.includes(n)).map((n) => t(`sup.day.${n}`)).join(", ");
    return `${times} · ${days}`;
  };

  const yours = empty ? null : (
    <Section title={t("sup.yours")}>
      <List>
        {ready.supplements.map((s) => (
          <ListItem
            key={s.id}
            title={
              <Link to={`?sheet=${s.id}`} aria-label={fill(t("sup.edit"), { name: s.name })}>
                {s.name}
              </Link>
            }
            description={
              <>
                <span>{scheduleOf(s)}</span>
                <span>{s.stock === undefined ? t("sup.stockUnknown") : fill(t("sup.stockOf"), { count: String(s.stock) })}</span>
                {!s.active && <span>{t("sup.paused")}</span>}
              </>
            }
            action={<Chevron />}
          />
        ))}
      </List>
    </Section>
  );

  return (
    <>
      <PageHeader back={<BackLink to="/checkin">{t("sup.back")}</BackLink>} title={t("sup.title")} subtitle={t("sup.lead")} {...(empty ? {} : { action: add(t("sup.new")) })} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          {dayView}
          <GestureHint />
          {ready.unreadable > 0 && <p className={styles["note"]}>{fill(t("sup.unreadable"), { count: String(ready.unreadable) })}</p>}
          {usesMeals && (
            <p className={styles["note"]}>
              {fill(t(ready.mealsOwn ? "sup.mealTimes" : "sup.mealTimesDefault"), ready.meals)}
              {!ready.mealsOwn && (
                <>
                  {" "}
                  <Link to={`?sheet=${TIMES}`}>{t("sup.mealTimesChange")}</Link>
                </>
              )}
            </p>
          )}
        </div>
        <div className={styles["column"]}>
          {adherence}
          {yours}
          <Section title={t("sup.more")}>
            <List label={t("sup.more")}>
              <ListItem title={<Link to={`?sheet=${TIMES}`}>{t("sup.meals.title")}</Link>} description={t("sup.meals.lead")} action={<Chevron />} />
              <ListItem title={<Link to="/meals/reminders">{t("sup.reminders")}</Link>} description={t("sup.remindersBody")} action={<Chevron />} />
              <ListItem title={<Link to="/meals/supplements">{t("sup.evidence")}</Link>} description={t("sup.evidenceBody")} action={<Chevron />} />
            </List>
          </Section>
        </div>
      </div>
      {sheet === TIMES && <MealTimesSheet key={TIMES} ctx={ctx} times={ready.meals} own={ready.mealsOwn} onClose={closeSheet} onDone={(text) => setNotice({ text })} />}
      {(sheet === NEW || editing !== null) && (
        <SupplementSheet
          key={sheet}
          ctx={ctx}
          supplement={editing}
          today={now.day}
          intakes={ready.intakes}
          onClose={closeSheet}
          onDone={(text, removed) => setNotice(removed === undefined ? { text } : { text, undo: undoRemoval(removed) })}
        />
      )}
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          {...(notice.undo === undefined
            ? {}
            : {
                action: (
                  <Button variant="text" onClick={() => void notice.undo?.()}>
                    {t("sup.undo")}
                  </Button>
                ),
              })}
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
