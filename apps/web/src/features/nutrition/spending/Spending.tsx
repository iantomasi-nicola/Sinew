import { extraPurchaseToData, findSpendBudget, putRecord, SPENDING_SETTINGS_COLLECTION, type ExtraPurchase } from "@sinew/data";
import { addDays, isBudgetPeriod, isIsoDate, minorUnitsPerMajor, type BudgetPeriod, type BudgetState, type IsoDate, type Money, type SpendBudget } from "@sinew/domain";
import { BarChart, Card, Chevron, Disclosure, EmptyState, ErrorState, Facts, IconButton, List, ListItem, Metric, PageHeader, QuietRow, Section, SegmentedControl, Skeleton, Split } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { dateTimeFormat } from "../../../i18n/intl";
import { useLocale } from "../../../i18n/LocaleProvider";
import type { Locale } from "../../../i18n/messages";
import { Icon } from "../../../icons/Icon";
import { fill, useFormat } from "../../pantry/format";
import { CURRENCY, DEFAULT_DAYS, type Kitchen, type KitchenData } from "../../pantry/kitchen";
import { useKitchen } from "../../pantry/useKitchen";
import styles from "../Nutrition.module.css";
import { NoticeBar, useNotice } from "../Notice";
import { BudgetSheet, writeBudget } from "./BudgetSheet";
import { ExtraPaidSheet } from "./ExtraPaidSheet";
import { SPENDING_MESSAGES } from "./messages";
import { spendingView, TREND, type GroupRow } from "./spending";

/** `/meals/spending`: what was paid for food in a week or a month, against the budget and the plan. */
export function Spending() {
  return <WithRuntime>{(runtime) => <Loader runtime={runtime} />}</WithRuntime>;
}

function Loader({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useFormat();
  const state = useKitchen(runtime, DEFAULT_DAYS);
  const settings = useCollection(runtime, SPENDING_SETTINGS_COLLECTION);
  const budget = useMemo(() => (settings.status === "ready" ? findSpendBudget(settings.records) : null), [settings]);
  const failed = state.status === "failed" ? state.message : settings.status === "failed" ? settings.message : null;
  if (failed !== null) return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: failed })}</ErrorState>;
  if (state.status !== "ready" || budget === null) return <Skeleton height="12rem" />;
  return <Screen runtime={runtime} kitchen={state.kitchen} data={state.data} budget={budget.ok ? budget.value : null} unreadableBudget={!budget.ok} />;
}

interface ScreenProps {
  readonly runtime: AppRuntime;
  readonly kitchen: Kitchen;
  readonly data: KitchenData;
  readonly budget: SpendBudget | null;
  readonly unreadableBudget: boolean;
}

function Screen({ runtime, kitchen, data, budget, unreadableBudget }: ScreenProps) {
  const t = useCatalog(SPENDING_MESSAGES);
  const format = useFormat();
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [notice, setNotice] = useNotice();
  const ctx = runtime.data.ctx;

  const asked = params.get("every");
  const every: BudgetPeriod = isBudgetPeriod(asked) ? asked : (budget?.every ?? "week");
  const askedDay = params.get("day");
  const day = isIsoDate(askedDay) && askedDay <= kitchen.today ? askedDay : kitchen.today;
  const byFood = params.get("by") === "food";
  const view = useMemo(() => spendingView({ data, prices: kitchen.prices, today: kitchen.today, budget, every, day }), [data, kitchen, budget, every, day]);

  /** The same screen with something changed: every choice is in the address. */
  const search = (change: Readonly<Record<string, string | null>>): string => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    return `?${next.toString()}`;
  };
  const go = (change: Readonly<Record<string, string | null>>): void => setParams(new URLSearchParams(search(change)), { replace: true });

  const header = <PageHeader back={<BackLink to="/shopping">{t("spend.back")}</BackLink>} title={t("spend.title")} subtitle={t("spend.lead")} />;
  if (typeof view === "string") {
    return (
      <>
        {header}
        <ErrorState retry title={t("spend.failed")}>{t("spend.failedBody")}</ErrorState>
      </>
    );
  }

  const { period, report } = view;
  const purchases = (n: number): string => (n === 1 ? t("spend.purchases.one") : fill(t("spend.purchases.other"), { count: String(n) }));
  const label = every === "week" ? `${format.day(period.from)} – ${format.day(period.to)}` : monthName(locale, period.from);
  const lowerNote = report.unpriced.count === 1 ? t("spend.lower.one") : report.unpriced.count > 1 ? fill(t("spend.lower"), { count: String(report.unpriced.count) }) : undefined;
  const estimateNote = view.extrasExpected === 1 ? t("spend.expectedNote.one") : view.extrasExpected > 1 ? fill(t("spend.expectedNote"), { count: String(view.extrasExpected) }) : undefined;
  const spentNote = report.total === null ? (report.unpriced.count > 0 ? t("spend.none") : t("spend.nothing")) : [lowerNote, estimateNote].filter((n) => n !== undefined).join(" · ") || undefined;

  const budgetLine = (state: BudgetState): string => {
    const whole = format.money(state.budget.amount);
    if (state.balance === null) return fill(t("spend.budgetUnknown"), { budget: whole });
    const amount = format.money(state.balance.amount);
    if (state.balance.direction === "over") return fill(t("spend.over"), { amount, budget: whole });
    const key = state.daysLeft === 0 ? "spend.left" : state.daysLeft === 1 ? "spend.leftDay" : "spend.leftDays";
    return fill(t(key), { amount, budget: whole, days: String(state.daysLeft) });
  };

  const restoreExtra = (previous: ExtraPurchase) => async (): Promise<void> => {
    const written = await putRecord(ctx, { collection: "extra_purchases", id: previous.id }, extraPurchaseToData(previous));
    setNotice(written.ok ? { text: t("spend.undone") } : { text: t("spend.writeFailed"), error: true });
  };
  const sheetRow = view.extraRows.find((row) => params.get("sheet") === `extra-${row.purchase.id}`);

  const restore = (previous: SpendBudget | null) => async (): Promise<void> => {
    const failed = await writeBudget(ctx, previous);
    setNotice(failed === null ? { text: t("spend.undone") } : { text: t("spend.writeFailed"), error: true });
  };

  const aside = (
    <Card>
      <SegmentedControl
        layout="fill"
        label={t("spend.period")}
        value={every}
        options={[
          { value: "week", label: t("spend.week") },
          { value: "month", label: t("spend.month") },
        ]}
        onChange={(value) => go({ every: value })}
      />
      <div className={styles["period"]}>
        <IconButton label={t("spend.previous")} onClick={() => go({ day: addDays(period.from, -1) })}>
          <Icon name="back" />
        </IconButton>
        <span className={styles["periodName"]} role="status">
          {label}
        </span>
        <IconButton label={t("spend.next")} disabled={period.to >= kitchen.today} onClick={() => go({ day: addDays(period.to, 1) })}>
          <Icon name="forward" />
        </IconButton>
      </div>
      <Metric size="display" label={t("spend.spent")} value={view.spent === null ? null : format.money(view.spent)} {...(spentNote === undefined ? {} : { note: spentNote })} />
      {view.budget !== null && <p className={view.budget.balance?.direction === "over" ? styles["warn"] : undefined}>{budgetLine(view.budget)}</p>}
      {unreadableBudget && <p className={styles["error"]}>{t("spend.budgetUnreadable")}</p>}
      <QuietRow>
        <Link to={search({ sheet: "budget" })}>{t(budget === null ? "spend.setBudget" : "spend.editBudget")}</Link>
      </QuietRow>
    </Card>
  );

  const rows = byFood ? view.foods : view.aisles;
  const nameOf = (row: GroupRow): string => (byFood ? (row.food?.name ?? t("spend.deletedFood")) : format.aisle(row.aisle));
  const { plan } = view;
  const amountOf = (money: Money | null): string => (money === null ? t("spend.planUnknown") : format.money(money));

  return (
    <>
      {header}
      <Split aside={aside}>
        {rows.length === 0 && view.extraRows.length === 0 ? (
          <EmptyState title={report.unpriced.count > 0 ? t("spend.none") : t("spend.nothing")}>{t("spend.unpricedBody")}</EmptyState>
        ) : rows.length === 0 ? null : (
          <Section title={t("spend.where")}>
            <SegmentedControl
              label={t("spend.by")}
              value={byFood ? "food" : "aisle"}
              options={[
                { value: "aisle", label: t("spend.byAisle") },
                { value: "food", label: t("spend.byFood") },
              ]}
              onChange={(value) => go({ by: value === "food" ? "food" : null })}
            />
            <List label={t("spend.where")}>
              {rows.map((row) => (
                <ListItem key={row.key} title={row.food !== null ? <Link to={`/meals/prices?sheet=${row.key}`}>{nameOf(row)}</Link> : nameOf(row)} description={purchases(row.purchases)} value={format.money(row.spent)} />
              ))}
            </List>
          </Section>
        )}

        {plan !== null && plan.planned !== null && (
          <Section title={t("spend.plan")} description={t("spend.planNote")}>
            <Card>
              <Facts
                items={[
                  { label: t("spend.planned"), value: amountOf(plan.planned) },
                  {
                    label: t("spend.difference"),
                    value: plan.partial || plan.difference === null ? t("spend.planUnknown") : plan.difference.direction === "even" ? t("spend.even") : fill(t(plan.difference.direction === "over" ? "spend.more" : "spend.less"), { amount: format.money(plan.difference.amount) }),
                  },
                ]}
              />
              {plan.plannedPartial && <p className={styles["note"]}>{t("spend.plannedPartial")}</p>}
            </Card>
          </Section>
        )}

        {view.trend.some((p) => p.total !== null && p.total > 0) && (
          <Section title={t("spend.trend")}>
            <Card>
              <BarChart
                label={fill(t("spend.trendLabel"), { count: String(TREND) })}
                emptyLabel={t("spend.trendEmpty")}
                loadingLabel={t("spend.loading")}
                tableLabel={t("spend.trend.table")}
                hintLabel={t("spend.trend.hint")}
                headers={{ category: t("spend.period"), value: t("spend.spent") }}
                missingLabel="?"
                formatValue={(v) => `${format.number(v, 0)} €`}
                bars={view.trend.map((p) => ({ label: format.day(p.from), value: p.total === null ? null : p.total / minorUnitsPerMajor(CURRENCY) }))}
              />
            </Card>
          </Section>
        )}

        <List label={t("spend.prices")}>
          <ListItem title={<Link to="/meals/prices">{t("spend.prices")}</Link>} description={t("spend.pricesBody")} action={<Chevron />} />
        </List>

        {view.extraRows.length > 0 && (
          <Disclosure title={t("spend.extras")} meta={String(view.extraRows.length)}>
            <p className={styles["note"]}>{t("spend.extrasNote")}</p>
            <List label={t("spend.extras")}>
              {view.extraRows.map(({ purchase, name }) => (
                <ListItem
                  key={purchase.id}
                  title={<Link to={search({ sheet: `extra-${purchase.id}` })}>{name ?? t("spend.extraDeleted")}</Link>}
                  description={`${format.day(purchase.day)} · ${purchase.paid === undefined ? t("spend.extraNoAmount") : purchase.paidSource === "expected" ? t("spend.extraExpected") : t("spend.extraTyped")}`}
                  {...(purchase.paid === undefined ? {} : { value: format.money(purchase.paid) })}
                />
              ))}
            </List>
          </Disclosure>
        )}
        {view.foodReport.unpriced.count > 0 && (
          <Disclosure title={t("spend.unpriced")} meta={String(view.foodReport.unpriced.count)}>
            <p className={styles["note"]}>{t("spend.unpricedBody")}</p>
            <List>
              {view.foodReport.unpriced.foodIds.map((id) => (
                <ListItem key={id} title={kitchen.foods.get(id)?.name ?? t("spend.deletedFood")} />
              ))}
            </List>
          </Disclosure>
        )}
        {view.recurring.length > 0 && (
          <Disclosure title={t("spend.recurring")} meta={String(view.recurring.length)}>
            <p className={styles["note"]}>{t("spend.recurringNote")}</p>
            <List>
              {view.recurring.map(({ extra, nextDue }) => (
                <ListItem
                  key={extra.id}
                  title={extra.name}
                  description={`${fill(t("spend.every"), { days: String(extra.repeatEveryDays) })} · ${nextDue === null || nextDue <= kitchen.today ? t("spend.dueNow") : fill(t("spend.dueOn"), { day: format.day(nextDue) })}`}
                  {...(extra.expectedPrice === undefined ? {} : { value: format.money(extra.expectedPrice) })}
                />
              ))}
            </List>
          </Disclosure>
        )}
      </Split>

      {params.get("sheet") === "budget" && (
        <BudgetSheet ctx={ctx} budget={budget} every={every} onClose={() => void navigate(search({ sheet: null }), { replace: true })} onDone={(text, previous) => setNotice({ text, undo: restore(previous) })} />
      )}
      {sheetRow !== undefined && (
        <ExtraPaidSheet ctx={ctx} purchase={sheetRow.purchase} name={sheetRow.name ?? t("spend.extraDeleted")} onClose={() => void navigate(search({ sheet: null }), { replace: true })} onDone={(text, previous) => setNotice({ text, undo: restoreExtra(previous) })} />
      )}
      <NoticeBar notice={notice} undoLabel={t("spend.undo")} />
    </>
  );
}

/** «dicembre 2026». */
const monthName = (locale: Locale, day: IsoDate): string => dateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
